// Textul Poveștii: se editează doar aici. Cifrele sunt mediile pe 5 rulări din simularea publicată (tabelele
// „Cât ține rezultatul de hazard” și „Avansul alertelor” din HUD); dacă se schimbă modelul, se schimbă și ele.
// „good” doar spune direcția; nu se colorează verde/roșu (acelea sunt culorile de stare).

export interface Chapter {
  title: string;
  text?: string;
  model?: { value: string; label: string; good: boolean }[];
  modelNote?: string;
  table?: { head: string[]; rows: string[][] };
  facts?: string[];
}

export const STORY_HEAD = {
  eyebrow: 'Povestea FLOW',
  lead: 'FLOW e prototipul nostru de la HACKSTAGE: un strat de crowd management pentru stațiunea NIBIRU.',
};

export const CHAPTERS: Chapter[] = [
  {
    title: 'Ideea',
    text: 'Suntem Backstage Agents. Ideea a pornit la evenimente: în momentele importante ale unui festival, aglomerația era cel mai rău lucru prin care puteai trece.',
  },
  {
    title: 'Ce spune modelul',
    model: [
      { value: '−52,7%', label: 'timp petrecut de oameni în zone „Foarte aglomerat”, când 40% au aplicația', good: true },
      { value: '−93,5%', label: 'drumuri făcute degeaba, spre o zonă deja plină', good: true },
      { value: '−28%', label: 'vânzări pierdute la coadă', good: true },
      { value: '17,1 min', label: 'cu cât înainte află operatorul că o zonă trece de 85%', good: true },
      { value: '3,6%', label: 'eroarea medie a estimării din senzorii simulați, pe zonă', good: true },
      { value: '−1,3%', label: 'vânzări încasate, după reducerile date de standuri', good: false },
    ],
    modelNote:
      'Rezultate de model, nu date NIBIRU: 100.000 de oameni simulați pe zi, media pe 5 rulări, ziua NIBIRU, față de aceeași zi fără FLOW.',
    table: {
      head: ['Cele două zile', 'NIBIRU', 'Beach, Please!'],
      rows: [
        ['Timp în zone „Foarte aglomerat”', '−52,7%', '−33,4%'],
        ['Drumuri făcute degeaba', '−93,5%', '−91,2%'],
        ['Avansul alertei, minute', '17,1', '18,5'],
        ['Vânzări, cu reduceri', '−1,3%', '+11%'],
        ['Timp la coada de ieșire', '−3,3%', '−19,8%'],
      ],
    },
  },
  {
    title: 'Ce n-a mers',
    facts: [
      'Mecanismul a fost corectat de trei ori după rezultate: dozare pe zonă, coduri limitate pe stand, fără standuri pline.',
      'O reparație care părea logică a ieșit mai slab la măsurare și a fost scoasă din cod.',
      'În ziua NIBIRU, standurile încasează cu 1,3% mai puțin: cea mai mare parte vine din redirecționare, iar ofertele nu o acoperă.',
      'Unele scene pierd public la vârf: cei care aleg o zonă liberă nu mai stau la concert. Raportăm cifrele așa cum ies.',
    ],
  },
  {
    title: 'Ce urmează',
    facts: [
      'De cerut organizatorilor: intrările pe oră la porți, capacitatea autorizată a zonelor și a porților de ieșire.',
      'Biletele vândute pe concert și plățile cashless, agregate pe stand.',
      'Cum pleacă oamenii spre parcări și autobuz.',
      'Permisiunea scrisă pentru nume și hartă.',
    ],
  },
];

export const REASONS: { title: string; text: string }[] = [
  { title: 'Vezi înainte să pornești.', text: 'Știi cât de plină e zona spre care mergi înainte să faci drumul.' },
  {
    title: 'Un om aprobă fiecare mesaj.',
    text: 'Sugestia de a te muta ajunge la tine doar după ce o aprobă operatorul.',
  },
  {
    title: 'Fără cont, fără poziția telefonului.',
    text: 'În prototip, zona ta e simulată; nu îți citim locația.',
  },
  {
    title: 'Ajutor la o atingere.',
    text: '„Urgență” trimite operatorului o cerere de ajutor și îți arată drumul spre cel mai apropiat punct de ajutor.',
  },
];
