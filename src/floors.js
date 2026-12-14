// Content for each stop on the lift, top to bottom. To reorder the building, move entries.
//
// The first entry is the roof (whole-tower view, the end of the visit). The entry with
// `lobby: true` is the ground floor and where the visit starts; entries after it are basements (underground, revealed with a cutaway). Lift numbers and
// the "Floor n ·" / "Basement ·" part of the kicker are worked out from the position, so only
// `kicker` (the name) needs writing. Each floor is linked to a diorama in world/scenes.js by `scene`.
// `site` names its screenshots in public/sites/ ({site}-desktop.jpg, -scroll.jpg, -mobile.jpg),
// shown by the Gallery and Devices scene variants, plus {site}-page-1.webp and -page-2.webp: two
// whole pages of the site, which the two wall prints scroll through (the laptop shows page 1; set
// `pages: false` on a floor that hasn't got them). Full-page captures are shrunk to 768 wide and at
// most 3072 tall (a big texture costs GPU memory); a 16:10 image is a still screen that stays put.

// Contact links: shown on the lobby and roof panels, and as clickable signs in the lobby scene
// (the scene's props are tagged with these keys).
export const contact = {
  linkedin: {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/josephmohan",
  },
  github: { label: "GitHub", href: "https://github.com/joe-mohan" },
};
const contactLinks = Object.values(contact);

const stops = [
  {
    id: "roof",
    roof: true,
    label: "Roof",
    kicker: "Topping out",
    title: "Ready to build the next floor (or skyscraper)",
    body: [
      "That's the whole building, from the kitchen to the crane. I'm always happy to talk about interesting projects. Excited for what the next stage brings.",
    ],
    links: contactLinks,
  },
  {
    id: "forza",
    site: "forza",
    logo: { src: "forza.svg", aspect: 99.52 / 86 }, // public/logos/, shown as a sign in the site variants
    label: "Forza",
    scene: "forza",
    kicker: "Forza",
    title: "Forza",
    // TODO(Joe): describe your work on forza.net, then add tags
    body: [
      "Work for the Forza racing series from Turn 10 Studios and Playground Games, at 1minus1.",
    ],
    tags: [],
    links: [{ label: "forza.net", href: "https://forza.net/" }],
  },
  {
    id: "riot",
    site: "riot",
    logo: { src: "ftw.svg", aspect: 96 / 36 },
    label: "Riot Games",
    scene: "riot",
    kicker: "Riot Games",
    title: "For The Win",
    body: [
      "A global player rewards platform. Working in a large engineering team, I led core frontend architecture and built backend APIs, Riot Account OAuth flows and real-time challenge progression.",
    ],
    tags: ["Frontend architecture", "OAuth", "Real-time"],
    links: [{ label: "ftw.riotgames.com", href: "https://ftw.riotgames.com/" }],
  },
  // TT Games: hidden for now; uncomment to bring the floor back
  // {
  //   id: 'tt-games',
  //   site: 'ttgames',
  //   logo: { src: 'ttgames.webp', aspect: 1 }, // PNG or WebP works too (white on transparent)
  //   siteHero: 'scroll', // its hero is a video, so lead with the news section
  //   pages: false, // no full-page screenshots yet
  //   label: 'TT Games',
  //   scene: 'ttgames',
  //   kicker: 'TT Games',
  //   title: 'TT Games',
  //   // TODO(Joe): describe your work on ttgames.com, then add tags
  //   body: ['Work for TT Games, the BAFTA-winning studio behind the LEGO® games, at 1minus1.'],
  //   tags: [],
  //   links: [{ label: 'ttgames.com', href: 'https://www.ttgames.com/' }],
  // },
  {
    id: "evo",
    site: "evo",
    logo: { src: "evo.svg", aspect: 59 / 55 },
    label: "Evo",
    scene: "evo",
    kicker: "Evo",
    title: "Evo & Evo Awards",
    body: [
      "Web experiences and high-concurrency community voting for the world's largest fighting-game tournament series, with custom shaders and interactive graphics.",
    ],
    tags: ["High concurrency", "Shaders", "Interactive graphics"],
    links: [
      { label: "evo.gg", href: "https://evo.gg/" },
      { label: "Evo Awards", href: "https://evo.gg/awards/" },
    ],
  },
  {
    id: "ttk-games",
    site: "ttk",
    logo: { src: "ttk.svg", aspect: 1720 / 397.8 }, // the TTK site's LogoLGSVG, traced clean (no distressing) so it extrudes as 3D letters
    label: "TTK Games",
    scene: "ttk",
    kicker: "TTK Games",
    title: "Studio launch",
    body: [
      "An animation-heavy launch site for the Stockholm-based AAA shooter studio, balancing fluid motion choreography with strict frame-rate and load-time budgets.",
    ],
    tags: ["Motion choreography", "Performance budgets", "Launch"],
    links: [{ label: "ttkgames.com", href: "https://ttkgames.com/" }],
  },
  {
    id: "blind-squirrel",
    site: "studio",
    logo: { src: "blindsquirrel.webp", aspect: 996 / 562, full: true }, // full: keep its own colours, on a light sign
    label: "Blind Squirrel",
    scene: "studio",
    kicker: "Blind Squirrel Games",
    title: "Studio platform",
    body: [
      "An interactive studio site for the AAA co-development studio, recognised with an Awwwards Honorable Mention.",
      "Rumour has it there's a squirrel loose on this floor.",
    ],
    tags: ["Motion", "Micro-interactions", "Awwwards HM"],
    links: [
      { label: "Visit site", href: "https://blindsquirrelentertainment.com/" },
      {
        label: "Awwwards",
        href: "https://www.awwwards.com/sites/blind-squirrel-games",
      },
    ],
  },
  {
    id: "1minus1",
    site: "agency",
    logo: { src: "1minus1.svg", aspect: 75 / 18 },
    label: "1minus1",
    scene: "agency",
    kicker: "1minus1",
    title: "The agency",
    body: [
      "My home since 2022: an award-winning creative agency for games and tech. Promoted to Senior in 2025, I lead full-stack builds, interactive frontends and production cloud deployments for game studios and esports brands.",
      "Every floor above this one was built here.",
    ],
    tags: ["Next.js / Nuxt", "NestJS", "AWS", "AI-assisted workflows"],
    links: [{ label: "1minus1.com", href: "https://www.1minus1.com/" }],
  },
  {
    id: "lobby",
    lobby: true, // the ground floor, and where the visit starts
    intro: true, // the page's main heading
    label: "Lobby",
    scene: "lobby",
    kicker: "Senior Full-Stack Developer",
    title: "Joseph Mohan",
    body: [
      "I build web platforms for game studios and esports brands, from interactive frontends to APIs and cloud infrastructure.",
      "Take the lift up: each floor is a project, built as you arrive.",
    ],
    links: contactLinks,
    hint: "Scroll down or swipe up to go up, the other way to go down. Arrow keys and the lift buttons work too. Drag to look around.",
    // Drawn as an architect's title block straight on the paper instead of a card.
    // Remove `titleBlock` to go back to the card.
    titleBlock: [
      ["Drawing", "Portfolio, general arrangement"],
      ["Drawn by", "Joseph Mohan"],
      ["Based", "London / South East UK"],
      ["Stack", "TypeScript · Next.js · Nuxt · NestJS · AWS"],
      ["Scale", "Not to scale"],
    ],
  },
  {
    id: "kitchen",
    label: "Kitchen",
    scene: "kitchen",
    kicker: "Before tech",
    title: "Head Chef",
    body: [
      "Over 10 years in professional kitchens, working up to Head Chef, manager and franchisee.",
      "That is where I learned to lead a team, keep an eye on the numbers and stay calm when every ticket is due at once.",
    ],
    tags: ["Leadership", "Commercial", "Calm under pressure"],
  },
];

/** Adds `lift` (button label), `underground` and the floor prefix of `kicker` from the order. */
function numberStops(list) {
  const lobby = list.findIndex((f) => f.lobby);
  if (list[0]?.roof !== true || lobby < 0)
    throw new Error("floors.js: needs the roof first and one lobby");
  const basements = list.length - 1 - lobby;
  return list.map((f, i) => {
    if (i === 0) return { ...f, lift: "R" };
    if (i === lobby)
      return { ...f, lift: "G", kicker: f.kicker ?? "Ground floor" };
    if (i > lobby) {
      const n = i - lobby;
      const lift = basements > 1 ? `B${n}` : "B";
      return {
        ...f,
        lift,
        underground: true,
        kicker: `${basements > 1 ? `Basement ${n}` : "Basement"} · ${f.kicker}`,
      };
    }
    const n = lobby - i;
    return { ...f, lift: String(n), kicker: `Floor ${n} · ${f.kicker}` };
  });
}

export const floors = numberStops(stops);

export const easterEggs = {
  pan: "🔥 Yes, chef! Ten years of Saturday-night service is good training for production incidents.",
  squirrel:
    "🐿️ You found the squirrel! Of course there was one on the Blind Squirrel floor.",
  coffee: "☕ Fuel for full-stack. This machine has seen a lot of deploys.",
  car: "🏁 Photo mode engaged. Hold still, it’s a long exposure.",
  blocks:
    "🧱 Plain blocks only on this floor; the famous ones belong to someone else.",
};
