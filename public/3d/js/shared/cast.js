// The kids you can play as in Double Take: Avijit, his cousins and his childhood friends. Data only (the server uses the names for bots).
// base: which model file; body: which body mesh (long skirts use a body without the hidden skin);
// pieces: mesh name -> [colour, second colour, pattern, pattern scale]. Patterns: plain, check, stripe, hstripe, dots,
//   floral (little flowers in the second colour), jacket (an open jacket in the first colour over a top in the second).
// face: 'boy', 'girl' or 'kanu' (made in js/kids.js); hairdo also takes bob, bangs and flowers.
//   A piece from the other model file is written 'girl.Kameez' (both files share one skeleton).
// hairdo: the hair made from the kid's own head (js/hair.js): cap 'crop' (boys' short cut) or 'girl'
//   (lies flat, middle of the head), plaits 1 or 2, pony, ribbon colours. hair: an extra modelled hairstyle on top.
// Everyday Indian kids: boys in a red shirt and dark trousers, a school uniform, a tee and knee shorts, a striped tee and half-pant,
// a half-sleeve checked shirt; girls in a frock with two plaits and ribbons, a salwar kameez with a dupatta and
// one long plait, a school pinafore, a kurti and leggings with a ponytail, a frock and a bob. Black hair, skin
// from fair to light wheatish.
const HAIR = 0x3d2a20;
export const CAST = [
  // Avijit: a mustard jacket over a grey tee, dark jeans
  { name: 'Avijit', bn: 'অভিজিৎ', base: 'boy', body: 'Body', skin: 0xe6b490, brows: 0x3a271d, h: 1.42,
    hairdo: { cap: 'crop', tuft: true, color: HAIR },
    pieces: { Tee: [0xe2a21c, 0x8c9096, 'jacket'], Sleeves: [0xe2a21c, 0, 'plain'], Collar: [0xe2a21c, 0, 'plain'], Trousers: [0x2c4468, 0, 'plain'], Sneakers: [0xf4f4f4, 0xd23a2c, 'plain'] } },
  // Titun: a pink flower-print frock, two plaits with red ribbons
  { name: 'Titun', bn: 'টিটুন', base: 'girl', body: 'BodySkirt', skin: 0xedbf9f, brows: 0x3a271d, h: 1.36,
    hairdo: { cap: 'girl', plaits: 2, ribbon: 0xe0203a, color: HAIR },
    pieces: { Tee: [0xffc2d6, 0, 'plain'], Frock: [0xff6f9c, 0xfff3f7, 'floral', 13, 'hem'], Sneakers: [0xffffff, 0xff6f9c, 'plain'] } },
  // Vombol: a blue and white striped tee, khaki shorts
  { name: 'Vombol', bn: 'ভোম্বল', base: 'boy', body: 'Body', skin: 0xdfa984, brows: 0x3a271d, h: 1.38,
    hairdo: { cap: 'crop', fringe: true, color: HAIR },
    pieces: { Tee: [0x2f7fd6, 0xf7f7f7, 'hstripe', 16], Shorts: [0xa58c5e, 0, 'plain'], Sneakers: [0x2f7fd6, 0xffffff, 'plain'] } },
  // Lullu, the youngest: a marigold salwar kameez with little flowers, a green dupatta
  { name: 'Lullu', bn: 'লুলু', base: 'girl', body: 'BodySkirt', skin: 0xe8b693, brows: 0x3a271d, h: 1.15,
    hairdo: { cap: 'girl', plaits: 1, ribbon: 0x1f9a62, color: HAIR },
    pieces: { Tee: [0xf5a22e, 0, 'plain'], Kameez: [0xf5a22e, 0xfff3c4, 'floral', 17, 'hem'], Trousers: [0xfff4e0, 0, 'plain'], Dupatta: [0x1f9a62, 0xbff2d8, 'stripe', 30] } },
  // Bisu: a crisp white school shirt with navy shorts
  { name: 'Bisu', bn: 'বিশু', base: 'boy', body: 'Body', skin: 0xeabb99, brows: 0x3a271d, h: 1.44,
    hairdo: { cap: 'crop', part: -1, color: HAIR },
    pieces: { Tee: [0xfbfbfb, 0, 'plain', 10, 'buttons'], Collar: [0xfbfbfb, 0, 'plain'], Shorts: [0x22356a, 0, 'plain'], Sneakers: [0x1c1c1c, 0xe8e8e8, 'plain'] } },
  // Kanu: shoulder-length hair with soft bangs and flowers, a little denim jacket over a sea-green flower frock (no pink for Kanu)
  { name: 'Kanu', bn: 'কানু', base: 'girl', body: 'BodySkirt', skin: 0xeec2a1, brows: 0x3a271d, h: 1.37, face: 'kanu',
    hairdo: { cap: 'girl', bob: true, bangs: true, noStrands: true, color: 0x3c281e, flowers: { color: 0xfff7fb, middle: 0xffc83a, side: 1 } },
    pieces: { Tee: [0x5a86c4, 0xfbfaf4, 'jacket'], Sleeves: [0x5a86c4, 0, 'plain'], Collar: [0x5a86c4, 0, 'plain'], Frock: [0x3fae96, 0xfffbe8, 'floral', 12, 'hem'], Sneakers: [0xffffff, 0x3fae96, 'plain'] } },
  // Munu: a purple kurti with gold flowers, white leggings, a ponytail
  { name: 'Munu', bn: 'মুনু', base: 'girl', body: 'BodySkirt', skin: 0xebbc9a, brows: 0x3a271d, h: 1.33,
    hairdo: { cap: 'girl', pony: true, ribbon: 0x9b4fd6, color: HAIR },
    pieces: { Tee: [0x7d43b8, 0, 'plain'], Kameez: [0x7d43b8, 0xf6d684, 'floral', 15, 'hem'], Trousers: [0xfaf6ef, 0, 'plain'], Sneakers: [0xffffff, 0x7d43b8, 'plain'] } },
  // Suvo: a green striped tee, grey knee shorts
  { name: 'Suvo', bn: 'শুভ', base: 'boy', body: 'Body', skin: 0xdaa27f, brows: 0x3a271d, h: 1.4,
    hairdo: { cap: 'crop', fringe: true, color: HAIR },
    pieces: { Tee: [0x2f9e57, 0xd8f2e0, 'hstripe', 11], KneeShorts: [0x4c4f5a, 0, 'plain'], Sneakers: [0xf2f2f2, 0x2f9e57, 'plain'] } },
  // Guddu: an orange checked shirt, brown trousers
  { name: 'Guddu', bn: 'গুড্ডু', base: 'boy', body: 'Body', skin: 0xe2ad89, brows: 0x3a271d, h: 1.36,
    hairdo: { cap: 'crop', part: 1, color: HAIR },
    pieces: { Tee: [0xe0812a, 0xf8e6c8, 'check', 10, 'buttons'], Collar: [0xe0812a, 0xf8e6c8, 'check', 10], Trousers: [0x4a3b30, 0, 'plain'], Sneakers: [0x4a3426, 0xd8c7b0, 'plain'] } },
];

export const BOT_NAMES = CAST.map((c) => c.name);
