// Textul Poveștii (12 §6.8). Regula: textul se editează doar aici; locurile „De scris de echipă”
// nu se inventează; dacă se schimbă modelul, se schimbă cifrele (cifrele: 08f §3; sensibilitatea: 09b §4).
// „good” doar spune direcția; nu se colorează verde/roșu (acelea sunt culorile de stare).

export interface Chapter {
  title: string;
  journal?: { date: string; text: string }[];
  model?: { value: string; label: string; good: boolean }[];
  modelNote?: string;
  table?: { head: string[]; rows: string[][] };
  facts?: string[];
  todo?: string;
  photo?: string;
}

export const STORY_HEAD = {
  eyebrow: 'Povestea FLOW',
  lead: 'FLOW e prototipul nostru de la HACKSTAGE: un strat de crowd management pentru stațiunea NIBIRU.',
  wipTitle: 'Pagină în lucru',
  wip: 'Povestea e a echipei și încă nu e scrisă. Ce vezi mai jos sunt locurile ei, faptele din jurnalul proiectului și cifrele modelului.',
};

export const CHAPTERS: Chapter[] = [
  {
    title: 'Ideea',
    todo: 'Cum a pornit ideea. Trei sau patru fraze, la persoana întâi: unde erați, ce ați văzut, cine a zis primul „hai să facem asta”.',
    photo: 'Echipa, la lucru',
  },
  {
    title: 'De ce',
    todo: 'Ce v-a făcut să construiți FLOW și pentru cine. O întâmplare adevărată dintr-o mulțime spune mai mult decât o definiție.',
  },
  {
    title: 'Cum a crescut',
    journal: [
      {
        date: '7 decembrie',
        text: 'Am măsurat o stare afișată mai stabilă: se schimbă mai rar, dar vânzările scad cu încă o jumătate de punct.',
      },
      { date: '8 decembrie', text: 'FLOW nu mai decide pe adevărul modelului, ci pe o estimare din senzori simulați.' },
      { date: '8 decembrie', text: 'Alertele anunță doar câți oameni trebuie, nu pe toată lumea din zonă.' },
      { date: '8 decembrie', text: 'Harta trece pe date reale: conturul, aleile și peluzele din OpenStreetMap.' },
      {
        date: '9 decembrie',
        text: 'FLOW ocolește doar zonele „Foarte aglomerat” și propune locuri din aceeași categorie: vânzările trec de pe minus pe zero.',
      },
      {
        date: '10 decembrie',
        text: 'Simularea devine mai realistă: capacități din suprafața reală, cozi la intrare, la standuri și la toalete, mers pe alei și zece stiluri de a alege.',
      },
      { date: '10 decembrie', text: 'Aplicația primește paginile de azi.' },
    ],
    todo: 'Ce s-a întâmplat în jurul acestor date: nopțile, certurile, momentul în care a mers prima oară.',
    photo: 'O captură veche a aplicației',
  },
  {
    title: 'Ce spune modelul',
    model: [
      {
        value: '−25,0%',
        label: 'timp petrecut de oameni în zone „Foarte aglomerat”, când 40% au aplicația (cu 10–20%, doar −4…−13%)',
        good: true,
      },
      { value: '17,1 min', label: 'cu cât înainte află operatorul că o zonă trece de 85%', good: true },
      { value: '3,6%', label: 'eroarea medie a estimării din senzorii simulați, pe zonă', good: true },
      { value: '+0,2%', label: 'vânzări: practic neschimbate', good: true },
      { value: '+88,6%', label: 'vânzări pierdute la coadă: cei trimiși spre standuri libere le umplu', good: false },
      { value: '+23%', label: 'de câte ori o zonă trece de 85%: FLOW nu le rărește, le scurtează', good: false },
    ],
    modelNote:
      'Rezultate de model, nu date NIBIRU: 100.000 de oameni simulați pe seară, media pe 5 rulări, seara de festival, față de aceeași seară fără FLOW.',
    table: {
      head: ['Pe scenarii', 'Festival', 'Seară fără festival', 'Weekend rock', 'Seară cu headliner'],
      rows: [
        ['Timp în zone „Foarte aglomerat”', '−25,0%', '−17,1%', '−26,4%', '−25,0%'],
        ['Avansul alertei, minute', '17,1', '16,9', '18,3', '17,1'],
        ['Vânzări, cu reduceri', '+0,2%', '+0,7%', '−0,2%', '+0,1%'],
        ['Vânzări pierdute la coadă', '+88,6%', '+32,5%', '+70,4%', '+88,6%'],
        ['Timp la coada de ieșire', '−3%', '−10%', '−1%', '−40%'],
      ],
    },
  },
  {
    title: 'Ce n-a mers',
    facts: [
      'Mecanismul a fost corectat de trei ori după rezultate: dozare pe zonă, coduri limitate pe stand, fără standuri pline.',
      'O reparație care părea logică a ieșit mai slab la măsurare și a fost scoasă din cod.',
      'După schimbările din 9 decembrie și modelul mai realist din 10 decembrie, FLOW scurtează timpul în zone foarte aglomerate cu 25%, nu cu 59% ca la început.',
      'Cu FLOW renunță mai mulți oameni la coadă: îi trimitem spre standuri libere, iar acelea se umplu. Raportăm cifra așa cum iese.',
    ],
    todo: 'Cu vorbele voastre: ce a fost cel mai greu și ce ați face altfel.',
  },
  {
    title: 'Ce urmează',
    facts: [
      'De cerut organizatorilor: intrările pe oră la porți, capacitatea autorizată a zonelor și a porților de ieșire.',
      'Biletele vândute pe concert și plățile cashless, agregate pe stand.',
      'Cum pleacă oamenii spre parcări și autobuz.',
      'Permisiunea scrisă pentru nume și hartă.',
    ],
    todo: 'Ce vreți să devină FLOW.',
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
