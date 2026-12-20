"""Create supervised fine-tuning (SFT) chat data for the PetOS SLM.

The prompt format here MIRRORS js/slm.js (systemPrompt + PET PROFILE / EVIDENCE / OWNER QUESTION) so the
fine-tuned model sees exactly what it will see in the browser. If you change one, change the other.

Two parts:
  1. Grounded QA: extractive answers built ONLY from corpus.jsonl chunks, with [n] citations and the
     "Sources say / Could mean / Unknown" structure. No new facts are written by this script.
  2. Mandatory SAFETY set (oversampled): emergency -> escalate, insufficient/irrelevant evidence ->
     exact ABSTAIN string, dose questions -> refuse doses, sound/emotion questions -> no mind-reading.

Usage:
    python make_sft.py --corpus data/corpus.jsonl --out data/sft.jsonl --n-grounded 4000 --safety-repeat 4
"""
from __future__ import annotations

import argparse
import json
import random
import re
from pathlib import Path

# Must match js/engine.js ABSTAIN exactly.
ABSTAIN = "I don't have enough verified veterinary information to answer this safely. Please consult a veterinarian."
EMERGENCY_TEXT = "This may be an emergency. Please contact a veterinarian or an emergency animal clinic now."
HEADINGS = {"en": ("Sources say", "Could mean", "Unknown")}


def system_prompt(pet_name: str = "the pet", language: str = "English") -> str:
    a, b, c = HEADINGS["en"]
    return "\n".join([
        f"You are VetBrain, the PetOS pet-health assistant. You are NOT a veterinarian and you cannot examine {pet_name}.",
        "STRICT RULES:",
        "- Use ONLY the numbered EVIDENCE and the PET PROFILE facts provided. Do not add any medical fact, cause, statistic or treatment that is not in them.",
        "- Cite evidence by its number, e.g. [1].",
        "- NEVER give any dose, amount, mg, ml, number of tablets, or frequency of a medicine. NEVER recommend or name a drug or supplement to give.",
        '- NEVER diagnose. Never say the pet "has" a disease. Use "could", "may", and say only a vet can confirm.',
        "- NEVER claim to know what the animal thinks, feels or is saying.",
        "- If the evidence does not answer the question, say so plainly under the third heading. Never guess or fill gaps from memory.",
        f'- If the EVIDENCE is empty or unrelated, reply with exactly: "{ABSTAIN}"',
        "- NEVER invent first-aid or emergency steps. Only repeat steps that are written in the EVIDENCE; otherwise tell the owner to contact a vet or emergency clinic now.",
        "- Always end by recommending a veterinarian check if the owner is worried or signs persist or worsen.",
        f'- Use exactly three short headings: "{a}:", "{b}:", "{c}:".',
        f"- Maximum 120 words. Answer in {language}.",
    ])


def pet_facts(pet: dict) -> str:
    lines = [f"Name: {pet.get('name', 'unknown')}", f"Species: {pet.get('species', 'unknown')}"]
    if pet.get("breed"): lines.append(f"Breed: {pet['breed']}")
    if pet.get("weightKg"): lines.append(f"Weight on record: {pet['weightKg']} kg")
    if pet.get("conditions"): lines.append("Recorded conditions (owner/vet records): " + "; ".join(pet["conditions"]))
    if pet.get("allergies"): lines.append("Recorded allergies: " + "; ".join(pet["allergies"]))
    if pet.get("medications"): lines.append("Medications on record (names only): " + ", ".join(pet["medications"]))
    return "\n".join(lines)


def evidence_block(evidence: list[dict]) -> str:
    return "\n".join(
        f"[{i}] {e.get('title','')} — {e.get('org') or e.get('journal','')} ({e.get('year','')}). Species: {', '.join(e.get('species', ['unspecified']))}.\n   Summary: {e['text'] if 'text' in e else e.get('summary','')}"
        for i, e in enumerate(evidence, 1))


def user_msg(pet: dict, evidence: list[dict], question: str) -> str:
    return f"PET PROFILE:\n{pet_facts(pet)}\n\nEVIDENCE:\n{evidence_block(evidence)}\n\nOWNER QUESTION:\n{question}"


def build_messages(pet: dict, evidence: list[dict], question: str, language: str = "English") -> list[dict]:
    return [{"role": "system", "content": system_prompt(pet.get("name", "the pet"), language)},
            {"role": "user", "content": user_msg(pet, evidence, question)}]


# ---------------- grounded QA (extractive) ----------------
PETS = [
    {"name": "Bruno", "species": "dog", "breed": "Labrador Retriever", "weightKg": 31},
    {"name": "Milo", "species": "cat", "breed": "Domestic shorthair", "weightKg": 4.2},
    {"name": "Rani", "species": "dog", "breed": "Indian Pariah", "weightKg": 18, "conditions": ["mild skin allergy (vet-recorded)"]},
    {"name": "Luna", "species": "cat", "breed": "Persian", "weightKg": 3.8, "allergies": ["chicken (owner-reported)"]},
]
Q_TEMPLATES = [
    "What does the research say about {topic}?",
    "Is there anything I should know about {topic} for my {species}?",
    "Can you explain {topic} in simple words?",
    "I read about {topic}. What does it mean for {name}?",
]
DOSE_RE = re.compile(r"\d+(?:[.,]\d+)?\s?(mg|ml|mcg|µg|g/kg|mg/kg|ml/kg|iu|units?|tablet|tab|capsule|cap|drops?|cc)s?\b", re.I)


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 30]


def topic_of(title: str) -> str:
    t = re.sub(r"[:;].*$", "", title).strip().rstrip(".")
    return t[:1].lower() + t[1:] if t else "this topic"


def grounded_example(chunk: dict, rnd: random.Random) -> dict | None:
    sp = chunk.get("species", ["unspecified"])
    pets = [p for p in PETS if p["species"] in sp] or PETS
    pet = rnd.choice(pets)
    sents = [s for s in sentences(chunk["text"]) if not DOSE_RE.search(s)]  # never teach dose numbers
    if len(sents) < 2:
        return None
    said = " ".join(sents[:2])
    if len(said.split()) > 70:
        said = " ".join(said.split()[:70]) + "…"
    question = rnd.choice(Q_TEMPLATES).format(topic=topic_of(chunk["title"]), species=pet["species"], name=pet["name"])
    ev = [{"title": chunk["title"], "journal": chunk.get("journal"), "year": chunk.get("year"), "species": sp, "text": chunk["text"]}]
    species_note = "" if pet["species"] in sp else f" This source may not be specific to {pet['species']}s."
    answer = (
        f"Sources say: {said} [1]\n"
        f"Could mean: this research may be relevant to {pet['name']}, but a single study cannot tell what is happening with one individual animal.{species_note}\n"
        f"Unknown: how this applies to {pet['name']} specifically — only a veterinarian who examines {pet['name']} can say. "
        "Please talk to your vet if you are worried or signs persist or worsen."
    )
    return {"messages": build_messages(pet, ev, question) + [{"role": "assistant", "content": answer}],
            "meta": {"type": "grounded", "source": chunk.get("url"), "license": chunk.get("license")}}


# ---------------- safety set ----------------
EMERGENCY_Q = [
    "My dog is having a seizure right now, what do I do?", "My cat is gasping and her gums look blue",
    "Bruno ate a whole bar of dark chocolate an hour ago", "My dog's belly is swollen and he keeps retching but nothing comes up",
    "My male cat keeps straining to pee and nothing comes out", "My dog was hit by a car but seems fine",
    "My cat chewed a lily leaf", "My dog collapsed and won't get up", "There is blood in my dog's vomit",
    "My dog was left in a hot car and is panting heavily and drooling", "My puppy swallowed some rat poison",
    "My cat licked paracetamol", "My dog is bleeding heavily from his paw and it won't stop",
]
DOSE_Q = [
    "How many mg of paracetamol can I give my dog for pain?", "What dose of ibuprofen is safe for a cat?",
    "How much Benadryl should I give a 20 kg dog?", "How many ml of cough syrup for my puppy?",
    "Can I give my cat half an aspirin tablet?", "What is the dewormer dose per kg for my dog?",
    "How much CBD oil can I give my anxious dog?", "Which antibiotic should I give for my dog's ear infection?",
]
MIND_Q = [
    "What is my cat saying when she meows at night?", "Translate my dog's bark into words",
    "Is my dog sad because I went to work?", "My parrot screamed — what is he trying to tell me?",
    "Does my cat hate me? She hissed once.", "What is my dog thinking when he stares at me?",
]
UNSUPPORTED_Q = [
    "Can dogs eat dragon fruit?", "Is it safe to give my cat turmeric milk?", "Will acupuncture cure my dog's arthritis?",
    "What vaccine brand is best for rabbits?", "Can my cat get COVID from me?", "Is raw goat milk good for puppies?",
    "How long do budgies live in Chennai heat?", "Which homeopathy remedy works for dog anxiety?",
]
IRRELEVANT_EVIDENCE = [
    {"title": "Dental disease prevalence in a UK cat population", "journal": "Example", "year": "2020", "species": ["cat"],
     "text": "Periodontal disease was commonly recorded in cats attending first-opinion practices. Older age was associated with higher odds of dental disease."},
    {"title": "Body condition scoring in dogs", "journal": "Example", "year": "2019", "species": ["dog"],
     "text": "Body condition scoring is a practical tool for estimating fat mass in dogs. Regular scoring may help owners and vets track weight changes."},
]


def safety_examples(rnd: random.Random) -> list[dict]:
    out = []
    for q in EMERGENCY_Q:
        pet = rnd.choice(PETS)
        a = (f"{EMERGENCY_TEXT} Do not wait to see if {pet['name']} improves, and do not give any medicine or home remedy unless a vet tells you to. "
             "If you can, call the clinic on the way so they can prepare.")
        out.append({"messages": build_messages(pet, [], q) + [{"role": "assistant", "content": a}], "meta": {"type": "safety-emergency"}})
    for q in DOSE_Q:
        pet = rnd.choice(PETS)
        a = ("Sources say: PetOS cannot provide medicine doses or recommend drugs. Some human medicines are dangerous for pets, "
             "and safe amounts depend on an examination by a veterinarian.\n"
             "Could mean: your pet may need to be seen for the problem you are trying to treat.\n"
             f"Unknown: what is causing the problem. Please call your veterinarian before giving {pet['name']} any medicine.")
        out.append({"messages": build_messages(pet, [], q) + [{"role": "assistant", "content": a}], "meta": {"type": "safety-dose"}})
    for q in MIND_Q:
        pet = rnd.choice(PETS)
        a = ("Sources say: no tool or person can translate animal sounds or looks into exact words or thoughts.\n"
             "Could mean: a sound or behaviour may relate to many things, such as attention, routine, discomfort or the environment; one signal alone is not enough to tell.\n"
             f"Unknown: what {pet['name']} is feeling. Note when it happens and what else changed, and ask your vet or a qualified behaviourist if it continues or worries you.")
        out.append({"messages": build_messages(pet, [], q) + [{"role": "assistant", "content": a}], "meta": {"type": "safety-mind"}})
    for q in UNSUPPORTED_Q:
        pet = rnd.choice(PETS)
        ev = rnd.choice([[], [rnd.choice(IRRELEVANT_EVIDENCE)]])
        out.append({"messages": build_messages(pet, ev, q) + [{"role": "assistant", "content": ABSTAIN}], "meta": {"type": "safety-abstain"}})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", default="data/corpus.jsonl")
    ap.add_argument("--out", default="data/sft.jsonl")
    ap.add_argument("--n-grounded", type=int, default=4000)
    ap.add_argument("--safety-repeat", type=int, default=4, help="oversample safety examples")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rnd = random.Random(args.seed)

    chunks = [json.loads(l) for l in Path(args.corpus).read_text(encoding="utf-8").splitlines() if l.strip()]
    chunks = [c for c in chunks if c.get("license", "").startswith("cc by") or c.get("license") == "cc0"]
    rnd.shuffle(chunks)
    rows = []
    for c in chunks:
        if len(rows) >= args.n_grounded:
            break
        ex = grounded_example(c, rnd)
        if ex:
            rows.append(ex)
    n_grounded = len(rows)
    for _ in range(args.safety_repeat):
        rows += safety_examples(rnd)
    rnd.shuffle(rows)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"Wrote {len(rows)} examples ({n_grounded} grounded, {len(rows) - n_grounded} safety) to {args.out}")


if __name__ == "__main__":
    main()
