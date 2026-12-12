// Descrierile și meniurile demonstrative ale standurilor (12 §7): scrise după numele și categoria locului,
// nu de la NIBIRU sau de la branduri; produsele și prețurile sunt inventate.
import type { Venue } from './world';

export type Menu = [item: string, lei: number][];
export interface VenueInfo {
  desc: string;
  menu?: Menu;
}

// Numele trece în litere mici, apoi se caută cuvintele ca subșiruri; prima potrivire din listă câștigă.
const FOOD: { words: string[]; desc: string; menu: Menu }[] = [
  {
    words: ['pizza', 'domino', 'trenta'],
    desc: 'Pizza la felie sau întreagă, scoasă din cuptor pe loc.',
    menu: [['Pizza Margherita', 38], ['Pizza Diavola', 44], ['Felie de pizza', 15], ['Limonadă', 16]],
  },
  {
    words: ['churros', 'donut', 'waffle', 'vafe', 'sweet', 'baklava', 'cannol', 'ice cream', 'popcorn', 'bâlci'],
    desc: 'Ceva dulce, de luat din mers.',
    menu: [['Porție clasică', 22], ['Porție cu topping', 28], ['Înghețată', 15], ['Apă', 8]],
  },
  {
    words: ['burg', 'vitium', 'meat', 'bbq'],
    desc: 'Burgeri și carne la grătar, făcute la comandă.',
    menu: [['Burger clasic', 42], ['Cheeseburger dublu', 54], ['Cartofi prăjiți', 16], ['Limonadă', 16]],
  },
  {
    words: ['chicken', 'kfc'],
    desc: 'Pui crocant, la bucată sau în meniu.',
    menu: [['Crispy strips', 32], ['Aripioare picante', 36], ['Meniu sandviș', 44], ['Suc', 12]],
  },
  {
    words: ['greek', 'ikaria'],
    desc: 'Bucătărie grecească: gyros, souvlaki și salate.',
    menu: [['Gyros', 36], ['Souvlaki', 40], ['Salată grecească', 30]],
  },
  {
    words: ['noodles', 'bao', 'japanos'],
    desc: 'Mâncare asiatică gătită la wok.',
    menu: [['Noodles cu pui', 40], ['Bao, 3 bucăți', 38], ['Edamame', 18]],
  },
  {
    words: ['taco', 'sombrero'],
    desc: 'Mâncare mexicană, de mâncat în picioare.',
    menu: [['Taco, 3 bucăți', 36], ['Burrito', 40], ['Nachos', 26]],
  },
  {
    words: ['doner', 'shaorm', 'pleșcavi', 'mici', 'jambon', 'transalpina', 'krust', 'kranz', 'cartof', 'rumenit'],
    desc: 'Grătar și mâncare de stradă.',
    menu: [['Mici, 4 bucăți', 28], ['Pleșcaviță', 34], ['Shaorma', 34], ['Cartofi prăjiți', 16]],
  },
];
const FOOD_OTHER: VenueInfo = {
  desc: 'Stand de mâncare din Food Corner.',
  menu: [['Meniul zilei', 45], ['Gustare', 25], ['Băutură', 12]],
};

// Meniul de bar, folosit la baruri și la music spot.
const BAR: Menu = [['Bere', 14], ['Cocktail', 32], ['Limonadă', 16], ['Apă', 8]];
const COFFEE: VenueInfo = {
  desc: 'Cafea de specialitate și ceva de ronțăit.',
  menu: [['Espresso', 10], ['Cappuccino', 14], ['Latte rece', 18], ['Croissant', 12]],
};

// Celelalte categorii, fără meniu: întâi se caută în nume, apoi descrierea categoriei.
const PLACES: [words: string[], desc: string][] = [
  [['hype play'], 'Sală de jocuri și experiențe interactive.'],
  [['parc de distracții'], 'Carusel, roată și jocuri pentru toate vârstele.'],
  [['muzeul planetelor'], 'Plimbare în aer liber printre planete uriașe.'],
  [['roata'], 'Roată panoramică, cu vedere peste stațiune și mare.'],
  [['space theatre'], 'Proiecții sub cupolă.'],
  [['tiroliana'], 'Tiroliană peste promenadă.'],
  [['reptile'], 'Expoziție de reptile.'],
  [['stand-up'], 'Sală de stand-up comedy.'],
  [['gaming', 'lounge'], 'Calculatoare și console, la oră.'],
  [['tattoo'], 'Tatuaje temporare și permanente.'],
  [['codițe'], 'Codițe împletite pe loc.'],
];
const BY_CAT: Record<string, string> = {
  scena: 'Scenă de concerte. Vezi ce cântă în Program.',
  experienta: 'Experiență din stațiune.',
  sport: 'Teren deschis, se joacă pe rând.',
  fashion: 'Magazin de haine și accesorii pe Fashion Street.',
  partener: 'Standul unui partener: jocuri, mostre și premii.',
};

export function venueInfo(v: Pick<Venue, 'name' | 'cat'>): VenueInfo {
  const name = v.name.toLowerCase();
  const has = (words: string[]) => words.some((w) => name.includes(w));
  if (v.cat === 'food') return FOOD.find((f) => has(f.words)) ?? FOOD_OTHER;
  if (v.cat === 'cafe') {
    return has(['coffee', 'kaf', '5 to go', 'book']) ? COFFEE : { desc: 'Bar cu băuturi reci și cocktailuri.', menu: BAR };
  }
  if (v.cat === 'music') return { desc: 'Music spot cu DJ și bar.', menu: BAR };
  return { desc: PLACES.find(([words]) => has(words))?.[1] ?? BY_CAT[v.cat] };
}
