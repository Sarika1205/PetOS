// PetOS curated veterinary knowledge index.
// Each entry is a SHORT PARAPHRASED SUMMARY (not a quotation) pointing to a real published source.
// reviewStatus is honest: demo summaries must be reviewed by a licensed veterinarian before production use.
// No drug dosages are stored or generated anywhere in PetOS.
const PENDING = 'Demo summary — pending veterinary review';

export const KB = [
  {
    id: 'aspca-foods', title: 'People Foods to Avoid Feeding Your Pets', org: 'ASPCA Animal Poison Control Center', year: 'web resource',
    section: 'Toxic foods', url: 'https://www.aspca.org/pet-care/aspca-poison-control/people-foods-avoid-feeding-your-pets',
    species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01', risk: 'high',
    keywords: ['chocolate', 'grape', 'raisin', 'xylitol', 'onion', 'garlic', 'macadamia', 'alcohol', 'caffeine', 'toxic', 'poison', 'food', 'ate', 'eat'],
    summary: 'Foods including chocolate, grapes and raisins, xylitol, onions, garlic and other alliums, macadamia nuts, alcohol and caffeine are listed as potentially harmful to pets. If ingestion is suspected, contact a veterinarian or an animal poison-control service promptly.',
    followUps: ['What exactly was eaten, and roughly how much?', 'When did it happen?', 'Is your pet showing vomiting, tremors, restlessness or weakness?'],
  },
  {
    id: 'merck-lily', title: 'Lily toxicosis in cats', org: 'Merck Veterinary Manual', year: 'online edition', section: 'Toxicology — plants',
    url: 'https://www.merckvetmanual.com', species: ['cat'], reviewStatus: PENDING, lastVerified: '2026-12-01', risk: 'high',
    keywords: ['lily', 'lilies', 'plant', 'flower', 'pollen'],
    summary: 'True lilies (Lilium) and daylilies (Hemerocallis) can cause acute kidney injury in cats, even after small exposures such as pollen. Exposure is treated as an emergency.',
  },
  {
    id: 'merck-gdv', title: 'Gastric Dilatation and Volvulus in Small Animals', org: 'Merck Veterinary Manual', year: 'online edition', section: 'Digestive system',
    url: 'https://www.merckvetmanual.com', species: ['dog'], reviewStatus: PENDING, lastVerified: '2026-12-01', risk: 'high',
    keywords: ['bloat', 'gdv', 'swollen', 'belly', 'abdomen', 'retching', 'stomach'],
    summary: 'Gastric dilatation-volvulus is a life-threatening emergency, more common in large, deep-chested dogs. Signs can include a distended abdomen, unproductive retching, restlessness and weakness. Immediate veterinary care is required.',
  },
  {
    id: 'wsava-nutrition', title: 'WSAVA Global Nutrition Guidelines', org: 'World Small Animal Veterinary Association (Freeman et al., J Small Anim Pract)', year: '2011',
    section: 'Nutritional assessment', url: 'https://wsava.org/global-guidelines/global-nutrition-guidelines/', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['nutrition', 'diet', 'feeding', 'food', 'weight', 'body condition', 'appetite', 'eating', 'kibble', 'calorie'],
    summary: 'WSAVA recommends a nutritional assessment as part of every veterinary examination, including body weight, body condition score and muscle condition score, and a review of diet history. Changes in appetite or weight warrant discussion with a veterinarian.',
    followUps: ['Has the food, treats or feeding routine changed recently?', 'Has your pet’s weight changed?'],
  },
  {
    id: 'aaha-canine-life', title: 'AAHA Canine Life Stage Guidelines', org: 'American Animal Hospital Association (Creevy et al., JAAHA)', year: '2019',
    section: 'Preventive care by life stage', url: 'https://www.aaha.org/resources/2019-aaha-canine-life-stage-guidelines/', species: ['dog'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['checkup', 'preventive', 'senior', 'puppy', 'adult', 'life stage', 'routine', 'exam', 'annual'],
    summary: 'AAHA describes preventive care by life stage (puppy, young adult, mature adult, senior, end of life), with at least yearly veterinary examinations and more frequent visits as dogs age or when health status changes.',
  },
  {
    id: 'aaha-feline-life', title: 'AAHA/AAFP Feline Life Stage Guidelines', org: 'AAHA & American Association of Feline Practitioners (Quimby et al., JFMS)', year: '2021',
    section: 'Preventive care by life stage', url: 'https://www.aaha.org/resources/2021-aaha-aafp-feline-life-stage-guidelines/', species: ['cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['checkup', 'preventive', 'senior', 'kitten', 'adult', 'life stage', 'routine', 'exam', 'annual', 'hiding', 'hide'],
    summary: 'Cats commonly mask signs of illness. The guidelines recommend at least yearly veterinary examinations and note that behaviour changes such as hiding, reduced grooming or changes in litter-box use can be early indicators of health problems.',
  },
  {
    id: 'wsava-vacc', title: 'WSAVA Guidelines for the Vaccination of Dogs and Cats', org: 'World Small Animal Veterinary Association (Squires et al., J Small Anim Pract)', year: '2024',
    section: 'Core vaccines', url: 'https://wsava.org/global-guidelines/vaccination-guidelines/', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['vaccine', 'vaccination', 'booster', 'rabies', 'parvo', 'distemper', 'shot', 'jab'],
    summary: 'WSAVA distinguishes core vaccines, recommended for all dogs or cats, from non-core vaccines chosen according to individual risk. Rabies is considered core where it is endemic or required by law. Your veterinarian sets the schedule.',
  },
  {
    id: 'wsava-pain', title: 'WSAVA Guidelines for the Recognition, Assessment and Treatment of Pain', org: 'World Small Animal Veterinary Association (Monteiro et al., J Small Anim Pract)', year: '2022',
    section: 'Recognising pain', url: 'https://wsava.org/global-guidelines/global-pain-council-guidelines/', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['pain', 'limp', 'limping', 'hurt', 'discomfort', 'posture', 'hunched', 'restless', 'lameness', 'grimace', 'stiff'],
    summary: 'Pain in dogs and cats is often shown through behaviour: changes in posture, reduced activity, reluctance to move, altered facial expression, restlessness or reduced appetite. Validated pain scales exist, and suspected pain should be assessed by a veterinarian.',
    interpretations: ['Changes in movement or posture can be associated with discomfort, but they can also have other causes.'],
    followUps: ['When did you first notice it?', 'Is it constant or only after rest or exercise?', 'Is your pet putting weight on all legs?'],
  },
  {
    id: 'fgs', title: 'Facial expressions of pain in cats: the development and validation of a Feline Grimace Scale', org: 'Evangelista et al., Scientific Reports', year: '2019',
    section: 'Action units', url: 'https://doi.org/10.1038/s41598-019-55693-8', species: ['cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['face', 'facial', 'ears', 'eyes', 'whiskers', 'grimace', 'expression', 'squint'],
    summary: 'The Feline Grimace Scale scores five facial action units (ear position, orbital tightening, muzzle tension, whisker change and head position) and was validated for detecting acute pain in cats by trained observers.',
  },
  {
    id: 'aaha-behavior', title: 'AAHA Canine and Feline Behavior Management Guidelines', org: 'American Animal Hospital Association (Hammerle et al., JAAHA)', year: '2015',
    section: 'Behaviour and training', url: 'https://www.aaha.org/resources/2015-aaha-canine-and-feline-behavior-management-guidelines/', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['behaviour', 'behavior', 'training', 'bark', 'barking', 'bite', 'biting', 'aggression', 'fear', 'scared', 'anxiety', 'stranger', 'hiding', 'punishment', 'reinforcement', 'puppy'],
    summary: 'The guidelines recommend reward-based (positive-reinforcement) training and advise against punishment-based methods, which can increase fear and aggression. Behaviour changes should prompt a medical evaluation, because pain and illness can affect behaviour.',
    interpretations: ['Many unwanted behaviours are normal behaviours shown in an unsuitable context, or are driven by fear, frustration or under-stimulation.'],
    followUps: ['When and where does the behaviour happen?', 'What happens just before and just after it?', 'Has anything changed at home recently?'],
  },
  {
    id: 'aaha-derm', title: 'AAHA Management of Allergic Skin Diseases in Dogs and Cats Guidelines', org: 'American Animal Hospital Association (Miller et al., JAAHA)', year: '2023',
    section: 'Pruritus', url: 'https://www.aaha.org/resources/2023-aaha-management-of-allergic-skin-diseases-in-dogs-and-cats-guidelines/', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['itch', 'itchy', 'scratch', 'scratching', 'skin', 'rash', 'hair loss', 'allergy', 'allergic', 'licking', 'flea', 'redness'],
    summary: 'Itching (pruritus) has many possible causes, including parasites such as fleas, infections and allergies. The guidelines recommend ruling out parasites and infection before an allergy diagnosis, with treatment directed by a veterinarian.',
    followUps: ['Where on the body is the scratching or licking?', 'Is parasite prevention up to date?', 'Have you seen redness, scabs or hair loss?'],
  },
  {
    id: 'pongracz-barks', title: 'Human listeners are able to classify dog barks recorded in different situations', org: 'Pongrácz, Molnár, Miklósi et al., Journal of Comparative Psychology', year: '2005',
    section: 'Acoustic context', url: 'https://doi.org/10.1037/0735-7036.119.2.136', species: ['dog'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['bark', 'barking', 'vocal', 'sound', 'whine', 'growl', 'howl'],
    summary: 'Dog barks recorded in different situations differ in acoustic features such as pitch, tonality and inter-bark interval, and listeners could partly categorise the situation. This supports interpreting vocalisations as context-dependent signals, not as words.',
  },
  {
    id: 'mccomb-purr', title: 'The cry embedded within the purr', org: 'McComb, Taylor, Wilson & Charlton, Current Biology', year: '2009',
    section: 'Solicitation purring', url: 'https://doi.org/10.1016/j.cub.2009.05.033', species: ['cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['purr', 'purring', 'meow', 'cry', 'vocal', 'sound'],
    summary: 'Some cats produce a solicitation purr, which includes a higher-frequency component and is used when seeking food from owners. Purring occurs in several contexts, including contentment and, in some cases, stress or illness.',
  },
  {
    id: 'merck-heat', title: 'Heatstroke in dogs and cats', org: 'Merck Veterinary Manual', year: 'online edition', section: 'Emergency medicine',
    url: 'https://www.merckvetmanual.com', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01', risk: 'high',
    keywords: ['heat', 'heatstroke', 'panting', 'hot', 'overheat', 'summer', 'temperature'],
    summary: 'Heatstroke is an emergency. Excessive panting, drooling, weakness, vomiting or collapse after heat exposure need immediate veterinary attention while starting gentle cooling with room-temperature (not ice-cold) water.',
  },
  {
    id: 'appetite', title: 'Anorexia and inappetence in small animals', org: 'Merck Veterinary Manual', year: 'online edition', section: 'Clinical signs',
    url: 'https://www.merckvetmanual.com', species: ['dog', 'cat'], reviewStatus: PENDING, lastVerified: '2026-12-01',
    keywords: ['eat', 'eating', 'appetite', 'hungry', 'food', 'breakfast', 'dinner', 'not eating', "hasn't eaten", 'inappetence', 'anorexia'],
    summary: 'Reduced appetite is a non-specific sign with many possible causes, from dental pain or stress to systemic illness. Cats that stop eating are at particular risk of complications, so prolonged inappetence in any pet should be assessed by a veterinarian.',
    interpretations: ['A short-lived dip in appetite can follow heat, excitement or a change in routine, but persistence or other signs matter.'],
    followUps: ['Is your pet drinking normally?', 'Any vomiting, diarrhoea or lethargy?', 'Is it refusing all food, or only its usual food?'],
  },
];
