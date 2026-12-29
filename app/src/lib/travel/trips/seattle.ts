// The seattle guide (docs/travel.md "Content"): its page, map tables and OSRM
// legs. Private values are {p:key} tokens (the trip note on the relay).
//
// The trip's facts (docs/travel.md "Trip facts"): what the markup can't show, what was verified, and the decisions that
// would otherwise get undone by accident. They bind every edit here.
// - English only. Its hikes open トレイル (each day's `hike.trail`).
// - The map came after the guide (2026-12-29, the user's call: the same way as the other trips, open maps): only `place`
//   ids on rows and plan bullets, the places and legs tables and the box's south edge were added; no row's or bullet's
//   words, time or note changed. Pins: OpenStreetMap (Nominatim, 2026-12-29), each result checked for its class and
//   town. Drives: OSRM free-flow (router.project-osrm.org, 2026-12-29), simplified (Douglas-Peucker, 5 m).
// - The base is the parents' home in Redmond. Its address is deliberately not in the data (someone's home, a public
//   repo): every Home pin is Redmond's city centre, (47.66941, −122.12388), Nominatim's "Redmond, Washington" (relation
//   237376: its city node, Downtown Redmond), its link a search for Redmond, WA. The cousin's house (day 4) has no pin.
// - The trailheads are トレイル's own: each track's first point (static/hiking/tracks/<slug>.json), so the trip map and
//   the trail agree; each within 15 m of OSM's trailhead node (Lake Twenty Two, Snow Lake, Lake Serene, Mount Pilchuck,
//   Smithbrook for Lake Valhalla, Talapus Lake, Stuart Lake). Paradise is the Skyline Loop's start by Paradise Inn (the
//   Jackson Visitor Center 65 m off). Snow Lake (day 5's lunch) is the track's turnaround on the east shore
//   (47.4685, −121.44836), not the lake's centroid 500 m out in the water. The Enchantments start at the Stuart Lake
//   trailhead; the traverse ends at the Snow Lakes trailhead, which no row arrives at (no pin).
// - The other pins (Nominatim): Sea-Tac's main terminal (way 23772634), Suzzallo Library for UW (relation 2955450), Pike
//   Place Market (way 363400641), Farrel-McWhirter Park (way 32544404), Carnation Farms (way 797677844), Harvold Berry
//   Farm (OSM has no point for the farm: the centroid of its named driveway, way 864019306, on the farm). Each place's
//   link is a Maps search for its name (no Google place ids were resolved: never invent one).
// - The bullets' places (a dot each, no legs: a bullet has no time or order; numbered after the day's row places), one
//   place a bullet, its main one where it names two (Nominatim): Marymoor Park (relation 6641326) for day 1's "Downtown
//   Redmond & Marymoor Park" (the town is day 11's, and the Home pins stand at its centre); Kerry Park (way 49734702); the
//   waterfront as Waterfront Park (way 1334956995, the promenade park along it); Kirkland and Downtown Kirkland as
//   Kirkland's city node (relation 237356, 50 m from the Downtown Kirkland directory board on Park Lane); Snoqualmie Falls
//   (waterfall, node 243088660); Leavenworth's city node (relation 237799); Downtown Redmond (the suburb, way 1428002952);
//   Bellevue Square (the mall, way 29234887) for "Bellevue Square & Downtown Park"; Pine Lake Park (way 233076808) for
//   "Lake Sammamish — Pine Lake Dock" (OSM has no Pine Lake on Lake Sammamish's shore: Pine Lake is the lake in the city
//   of Sammamish, its dock at that park); the Ballard Locks (Hiram M. Chittenden Locks, way 292961531; OSM has no fish
//   ladder of its own); Gas Works Park (relation 1047789); Evans Creek Preserve (way 422278033). A bullet naming a row's
//   place has none (day 4's Pike Place Market and Suzzallo & Allen Libraries: s4-2 and s4-1 already).
// - Not pinned: Cascade Rose Alpacas (not in OpenStreetMap: never guessed); chains with no branch said (Walmart, H-Mart,
//   Trader Joe's, Target, World Market, Läderach, HeyTea, Chipotle); Ivar's (several, none said); "Seafair or Bellevue
//   4th of July event" (one or the other); the cousin's house and the brother's work (Makistand: family, as the home); the car camp near Leavenworth (no place said); things
//   done anywhere (fireworks, sunset, the cooking class, board games, returning the SUP); the "Go home" events (the drive
//   back retraces the way out); day 4's "Depart UW" (a leg's place is where the day sets off only). Day 6 starts at
//   Farrel-McWhirter Park (no row leaves home); day 10 is the trailhead alone (the night before was the car in
//   Leavenworth).
// - Drive times, OSRM free-flow per leg (the hikes' `drive` and the rows' own minutes are the guide's, as written):
//   Sea-Tac ↔ Redmond 38 km / 35 min, Redmond → Lake 22 77.6 km / 1 h 23, → UW 21.4 km / 23 min, UW → Pike Place
//   8.3 km / 12 min, Redmond → Snow Lake trailhead 80.1 km / 1 h 06, Farrel-McWhirter → Carnation Farms 14.6 km / 20 min,
//   → Harvold 5.1 km / 8 min, Redmond → Paradise 174.5 km / 2 h 56, → Lake Serene 66 km / 1 h 07, → Mt Pilchuck
//   86.8 km / 1 h 45, → Smithbrook 123.8 km / 1 h 59, → Talapus 72.1 km / 1 h 13. The walk up to Snow Lake is the
//   guide's 2 h 30.
// - The box's south edge is 46.7 (was 46.75): the drive to Paradise enters by the Nisqually entrance (46.73).
import type { Trip } from '../types.ts';

export const seattle: Trip = {
  id: "seattle",
  title: { en: "Seattle" },
  eyebrow: { en: "Cascades · 18 days" },
  sub: { en: "Jul 2 – Jul 19 · WA, USA" },
  start: "2026-07-02",
  end: "2026-07-19",
  tz: "America/Los_Angeles",
  cover: { src: "travel/seattle/cover.webp", w: 560, h: 240 },
  dayColors: [
    "#1f6fe0", "#e0453f", "#00996f", "#e07c00", "#8a3fd6", "#0aa2bd",
    "#1f6fe0", "#e0453f", "#00996f", "#e07c00", "#8a3fd6", "#0aa2bd",
    "#1f6fe0", "#e0453f", "#00996f", "#e07c00", "#8a3fd6", "#0aa2bd"
  ],
  bbox: [-122.45, 46.7, -120.6, 48.15],
  days: [
    {
      n: 1,
      date: "2026-07-02",
      title: { en: "Arrival & Errands" },
      rows: [
        { t: "9:36", kind: "flight", text: { en: "Land — Flight DL166" } },
        { t: "", kind: "event", text: { en: "Picked up by parents" }, place: "s1-0" },
        { t: "~12:00", kind: "stop", text: { en: "Arrive back home" }, place: "s1-1" }
      ],
      sections: [
        {
          head: { en: "Afternoon errands" },
          kind: "bul",
          rows: [
            { text: { en: "Walmart" }, note: { en: "BIMBO sweet crispy wheels · strawberry shortcake ice cream" } },
            { text: { en: "H-Mart" }, note: { en: "Gas canisters" } },
            { text: { en: "Trader Joe's" }, note: { en: "Rainier cherries" } },
            { text: { en: "Target" } },
            { text: { en: "Downtown Redmond & Marymoor Park" }, place: "s1-2" },
            { text: { en: "Bro makes ice cream" } }
          ]
        }
      ]
    },
    {
      n: 2,
      date: "2026-07-03",
      title: { en: "Lake 22" },
      rows: [
        { t: "7:00", kind: "leg", text: { en: "Leave house" }, place: "s2-0" },
        { t: "8:30", kind: "stop", text: { en: "Start hike" }, place: "s2-1" },
        { t: "10:30", kind: "event", text: { en: "Brunch" } },
        { t: "11:30", kind: "event", text: { en: "Continue hike" } },
        { t: "13:00", kind: "event", text: { en: "Go home" } },
        { t: "", kind: "event", text: { en: "Chipotle dinner" } }
      ],
      photo: {
        src: "travel/seattle/lake-22.webp",
        w: 720,
        h: 480,
        alt: { en: "Lake 22 in the North Cascades" },
        caption: { en: "Granite Falls, WA" }
      },
      hike: {
        level: "mod",
        km: 9.8,
        gainM: 444,
        route: { en: "Out & back" },
        drive: { en: "1h 30m" },
        time: { en: "3 h 17 min" },
        pass: { en: "NW Forest Pass or day-use fee" },
        where: { en: "Granite Falls, WA" },
        trail: "lake-22"
      }
    },
    {
      n: 3,
      date: "2026-07-04",
      title: { en: "4th of July" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Visit bro at Makistand" } },
            { text: { en: "Burgers or hotdogs for lunch" } },
            {
              text: { en: "Seafair or Bellevue 4th of July event" },
              note: { en: "visitbellevuewa.com · seafair.org/4th-of-july" }
            },
            { text: { en: "Watch fireworks" } }
          ]
        }
      ]
    },
    {
      n: 4,
      date: "2026-07-05",
      title: { en: "Seattle City Day" },
      rows: [
        { t: "9:30", kind: "leg", text: { en: "Depart from house" }, place: "s4-0" },
        { t: "10:30", kind: "stop", text: { en: "Arrive at UW" }, place: "s4-1" },
        { t: "11:30", kind: "leg", text: { en: "Depart UW" } },
        { t: "12:00", kind: "stop", text: { en: "Lunch at Pike Place" }, place: "s4-2" }
      ],
      sections: [
        {
          head: { en: "Downtown Seattle" },
          kind: "bul",
          rows: [
            { text: { en: "Pike Place Market" }, note: { en: "Original Starbucks · Pike Place Chowder" } },
            { text: { en: "Kerry Park" }, place: "s4-3" },
            { text: { en: "Suzzallo & Allen Libraries" } },
            { text: { en: "Waterfront area" }, place: "s4-4" }
          ]
        },
        {
          head: { en: "Evening" },
          kind: "bul",
          rows: [
            { text: { en: "Cousin's house for SUP · dinner with cousins" } },
            { text: { en: "Kirkland in the evening" }, place: "s4-5" },
            { text: { en: "Watch sunset — 9:02 PM" } }
          ]
        }
      ]
    },
    {
      n: 5,
      date: "2026-07-06",
      title: { en: "Snow Lake" },
      rows: [
        { t: "8:30", kind: "leg", go: { mode: "drive", min: 60 }, text: { en: "Leave house" }, place: "s5-0" },
        { t: "9:30", kind: "stop", text: { en: "Arrive & start hike" }, note: { en: "~2.5 h up" }, place: "s5-1" },
        { t: "12:00", kind: "stop", text: { en: "Reach Snow Lake — lunch" }, place: "s5-2" },
        { t: "13:00", kind: "event", text: { en: "Descend" } },
        { t: "15:00", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/snow-lake.webp",
        w: 720,
        h: 480,
        alt: { en: "Snow Lake near Snoqualmie Pass" },
        caption: { en: "Snoqualmie Pass, WA" }
      },
      hike: {
        level: "mod",
        km: 10.8,
        gainM: 514,
        route: { en: "Out & back" },
        drive: { en: "1h 10m" },
        time: { en: "3 h 40 min" },
        pass: { en: "NW Forest Pass or day-use fee" },
        where: { en: "Snoqualmie Pass, WA" },
        trail: "snow-lake"
      }
    },
    {
      n: 6,
      date: "2026-07-07",
      title: { en: "Farms & Alpacas" },
      rows: [
        { t: "9:00", kind: "stop", text: { en: "Farrel-McWhirter Park" }, place: "s6-0" },
        { t: "11:00", kind: "stop", text: { en: "Carnation Farms" }, place: "s6-1" },
        { t: "13:00", kind: "stop", text: { en: "Harvold Berry Farm — raspberry U-pick" }, note: { en: "harvoldberryfarm.com" }, place: "s6-2" },
        { t: "15:00", kind: "stop", text: { en: "Cascade Rose Alpacas" } }
      ]
    },
    {
      n: 7,
      date: "2026-07-08",
      title: { en: "Skyline Trail Loop" },
      rows: [
        { t: "6:00", kind: "leg", go: { mode: "drive", min: 180 }, text: { en: "Depart" }, place: "s7-0" },
        { t: "9:30", kind: "stop", text: { en: "Start hike" }, place: "s7-1" },
        { t: "12:00", kind: "event", text: { en: "Lunch" } },
        { t: "13:00", kind: "event", text: { en: "Descend" } },
        { t: "15:30", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/skyline-loop.webp",
        w: 720,
        h: 480,
        alt: { en: "Skyline Loop on Mount Rainier" },
        caption: { en: "Paradise, Mt. Rainier NP" }
      },
      hike: {
        level: "hard",
        km: 9.2,
        gainM: 543,
        route: { en: "Loop" },
        drive: { en: "3h" },
        time: { en: "~3 h 30 min" },
        pass: { en: "Mount Rainier NP entrance fee" },
        where: { en: "Paradise, Mt. Rainier NP" },
        trail: "skyline-loop"
      }
    },
    {
      n: 8,
      date: "2026-07-09",
      title: { en: "Snoqualmie Falls" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Snoqualmie Falls with Mom & Dad" }, place: "s8-0" },
            { text: { en: "Souvenir shopping in the afternoon" } }
          ]
        }
      ]
    },
    {
      n: 9,
      date: "2026-07-10",
      title: { en: "Leavenworth" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Drive to Leavenworth (afternoon/evening)" }, place: "s9-0" },
            { text: { en: "Camp out in the car" } }
          ]
        }
      ]
    },
    {
      n: 10,
      date: "2026-07-11",
      title: { en: "The Enchantments" },
      rows: [
        { t: "5:00", kind: "stop", text: { en: "Start hike (with Chris)" }, place: "s10-0" },
        { t: "<21:00", kind: "event", text: { en: "Finish before sunset" }, note: { en: "Bring the water filter!" } }
      ],
      photo: {
        src: "travel/seattle/enchantments.webp",
        w: 720,
        h: 480,
        alt: { en: "The Enchantments alpine lakes" },
        caption: { en: "Leavenworth, WA" }
      },
      hike: {
        level: "epic",
        km: 30.7,
        gainM: 1477,
        route: { en: "Point to point" },
        drive: { en: "2h 40m" },
        time: { en: "10–13 h" },
        pass: { en: "Overnight permit (lottery)" },
        where: { en: "Leavenworth, WA" },
        trail: "enchantments"
      }
    },
    {
      n: 11,
      date: "2026-07-12",
      title: { en: "Bro Day" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Hang out with bro · shop for ingredients" } },
            { text: { en: "Downtown Redmond" }, note: { en: "Movie-theater butter popcorn" }, place: "s11-0" },
            { text: { en: "Cooking class — make matcha tart" } },
            { text: { en: "Shopping: Bellevue Square & Downtown Park" }, place: "s11-1" },
            { text: { en: "Läderach chocolate · HeyTea boba" } },
            { text: { en: "Board games · watch a movie" } }
          ]
        }
      ]
    },
    {
      n: 12,
      date: "2026-07-13",
      title: { en: "Lake Serene" },
      rows: [
        { t: "8:00", kind: "leg", go: { mode: "drive", min: 60 }, text: { en: "Depart" }, place: "s12-0" },
        { t: "9:00", kind: "stop", text: { en: "Start hike" }, place: "s12-1" },
        { t: "12:00", kind: "event", text: { en: "Lunch" } },
        { t: "13:00", kind: "event", text: { en: "Descend" } },
        { t: "16:00", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/bridal-veil.webp",
        w: 720,
        h: 480,
        alt: { en: "Bridal Veil Falls and Lake Serene" },
        caption: { en: "Gold Bar, WA" }
      },
      hike: {
        level: "hard",
        km: 12.9,
        gainM: 828,
        route: { en: "Out & back" },
        drive: { en: "1h" },
        time: { en: "5 h 10 min" },
        pass: { en: "NW Forest Pass" },
        where: { en: "Gold Bar, WA" },
        trail: "bridal-veil"
      }
    },
    {
      n: 13,
      date: "2026-07-14",
      title: { en: "Mt Pilchuck" },
      rows: [
        { t: "8:00", kind: "leg", text: { en: "Depart" }, place: "s13-0" },
        { t: "9:45", kind: "stop", text: { en: "Start hike" }, place: "s13-1" },
        { t: "12:00", kind: "event", text: { en: "Lunch" } },
        { t: "13:00", kind: "event", text: { en: "Descend" } },
        { t: "14:30", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/mount-pilchuck.webp",
        w: 720,
        h: 480,
        alt: { en: "Mt Pilchuck summit lookout" },
        caption: { en: "Granite Falls, WA" }
      },
      hike: {
        level: "hard",
        km: 8.7,
        gainM: 653,
        route: { en: "Out & back" },
        drive: { en: "1h 45m" },
        time: { en: "~3 h 30 min" },
        pass: { en: "NW Forest Pass" },
        where: { en: "Granite Falls, WA" },
        trail: "mount-pilchuck"
      }
    },
    {
      n: 14,
      date: "2026-07-15",
      title: { en: "SUP Day" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Lake Sammamish — Pine Lake Dock" }, place: "s14-0" },
            { text: { en: "Downtown Kirkland" }, place: "s14-1" },
            { text: { en: "Watch sunset" } }
          ]
        }
      ]
    },
    {
      n: 15,
      date: "2026-07-16",
      title: { en: "Lake Valhalla" },
      rows: [
        { t: "7:30", kind: "leg", text: { en: "Depart" }, place: "s15-0" },
        { t: "9:00", kind: "stop", text: { en: "Start hike" }, place: "s15-1" },
        { t: "11:30", kind: "event", text: { en: "Lunch" } },
        { t: "12:30", kind: "event", text: { en: "Descend" } },
        { t: "15:00", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/lake-valhalla.webp",
        w: 720,
        h: 480,
        alt: { en: "Lake Valhalla on the Pacific Crest Trail" },
        caption: { en: "Leavenworth, WA" }
      },
      hike: {
        level: "mod",
        km: 10.3,
        gainM: 418,
        route: { en: "Out & back" },
        drive: { en: "1h 30m" },
        time: { en: "3 h 16 min" },
        pass: { en: "NW Forest Pass or parking fee" },
        where: { en: "Leavenworth, WA" },
        trail: "lake-valhalla"
      }
    },
    {
      n: 16,
      date: "2026-07-17",
      title: { en: "Souvenirs & Ballard" },
      rows: [],
      sections: [
        {
          kind: "bul",
          rows: [
            { text: { en: "Trader Joe's · World Market" }, note: { en: "Souvenir shopping" } },
            { text: { en: "Ballard Locks Fish Ladder" }, place: "s16-0" },
            { text: { en: "Gas Works Park" }, place: "s16-1" },
            { text: { en: "Ivars" } },
            { text: { en: "Evan's Creek Preserve" }, place: "s16-2" },
            { text: { en: "Return SUP" } }
          ]
        }
      ]
    },
    {
      n: 17,
      date: "2026-07-18",
      title: { en: "Lake Talapus" },
      rows: [
        { t: "7:00", kind: "leg", text: { en: "Depart" }, place: "s17-0" },
        { t: "8:30", kind: "stop", text: { en: "Start hike" }, place: "s17-1" },
        { t: "10:00", kind: "event", text: { en: "Brunch" } },
        { t: "11:00", kind: "event", text: { en: "Descend" } },
        { t: "12:00", kind: "event", text: { en: "Go home" } }
      ],
      photo: {
        src: "travel/seattle/talapus-lake.webp",
        w: 720,
        h: 480,
        alt: { en: "Talapus and Olallie lakes" },
        caption: { en: "Snoqualmie Pass, WA" }
      },
      hike: {
        level: "mod",
        km: 5.6,
        gainM: 200,
        route: { en: "Out & back" },
        drive: { en: "1h 10m" },
        time: { en: "1 h 42 min" },
        pass: { en: "NW Forest Pass" },
        where: { en: "Snoqualmie Pass, WA" },
        trail: "talapus-lake"
      }
    },
    {
      n: 18,
      date: "2026-07-19",
      title: { en: "Fly Home to Japan" },
      rows: [
        { t: "7:30", kind: "leg", text: { en: "Depart from home" }, place: "s18-0" },
        { t: "8:30", kind: "stop", text: { en: "Arrive at airport" }, note: { en: "Arrive 3 h before" }, place: "s18-1" },
        { t: "11:50", kind: "flight", text: { en: "Departure" } }
      ]
    }
  ],
  logistics: [],
  places: [
    { id: "s1-0", kind: "stop", name: { en: "Seattle-Tacoma Airport" }, lat: 47.44248, lon: -122.3013, day: 1, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Seattle-Tacoma+International+Airport" },
    { id: "s1-1", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 1, i: 1, min: 720, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s1-2", kind: "stop", name: { en: "Marymoor Park" }, lat: 47.65866, lon: -122.11111, day: 1, i: 2, link: "https://www.google.com/maps/search/?api=1&query=Marymoor+Park+Redmond+WA" },
    { id: "s2-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 2, i: 0, min: 420, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s2-1", kind: "stop", name: { en: "Lake 22 Trailhead" }, lat: 48.07686, lon: -121.74586, day: 2, i: 1, min: 510, link: "https://www.google.com/maps/search/?api=1&query=Lake+22+Trailhead+Granite+Falls+WA" },
    { id: "s4-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 4, i: 0, min: 570, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s4-1", kind: "stop", name: { en: "Suzzallo Library, UW" }, lat: 47.65581, lon: -122.30805, day: 4, i: 1, min: 630, link: "https://www.google.com/maps/search/?api=1&query=Suzzallo+Library+Seattle" },
    { id: "s4-2", kind: "stop", name: { en: "Pike Place Market" }, lat: 47.6094, lon: -122.34141, day: 4, i: 2, min: 720, link: "https://www.google.com/maps/search/?api=1&query=Pike+Place+Market+Seattle" },
    { id: "s4-3", kind: "stop", name: { en: "Kerry Park" }, lat: 47.62936, lon: -122.3599, day: 4, i: 3, link: "https://www.google.com/maps/search/?api=1&query=Kerry+Park+Seattle" },
    { id: "s4-4", kind: "stop", name: { en: "Seattle Waterfront" }, lat: 47.60374, lon: -122.33841, day: 4, i: 4, link: "https://www.google.com/maps/search/?api=1&query=Waterfront+Park+Seattle" },
    { id: "s4-5", kind: "stop", name: { en: "Kirkland" }, lat: 47.67654, lon: -122.20708, day: 4, i: 5, link: "https://www.google.com/maps/search/?api=1&query=Downtown+Kirkland+WA" },
    { id: "s5-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 5, i: 0, min: 510, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s5-1", kind: "stop", name: { en: "Snow Lake Trailhead" }, lat: 47.44542, lon: -121.42353, day: 5, i: 1, min: 570, link: "https://www.google.com/maps/search/?api=1&query=Snow+Lake+Trailhead+Snoqualmie+Pass+WA" },
    { id: "s5-2", kind: "stop", name: { en: "Snow Lake" }, lat: 47.4685, lon: -121.44836, day: 5, i: 2, min: 720, link: "https://www.google.com/maps/search/?api=1&query=Snow+Lake+Snoqualmie+Pass+WA" },
    { id: "s6-0", kind: "stop", name: { en: "Farrel-McWhirter Park" }, lat: 47.69531, lon: -122.08133, day: 6, i: 0, min: 540, link: "https://www.google.com/maps/search/?api=1&query=Farrel-McWhirter+Park+Redmond+WA" },
    { id: "s6-1", kind: "stop", name: { en: "Carnation Farms" }, lat: 47.6757, lon: -121.95285, day: 6, i: 1, min: 660, link: "https://www.google.com/maps/search/?api=1&query=Carnation+Farms+Carnation+WA" },
    { id: "s6-2", kind: "stop", name: { en: "Harvold Berry Farm" }, lat: 47.67182, lon: -121.9109, day: 6, i: 2, min: 780, link: "https://www.google.com/maps/search/?api=1&query=Harvold+Berry+Farm+Carnation+WA" },
    { id: "s7-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 7, i: 0, min: 360, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s7-1", kind: "stop", name: { en: "Paradise, Mt. Rainier NP" }, lat: 46.78626, lon: -121.73608, day: 7, i: 1, min: 570, link: "https://www.google.com/maps/search/?api=1&query=Jackson+Visitor+Center+Paradise+Mount+Rainier" },
    { id: "s8-0", kind: "stop", name: { en: "Snoqualmie Falls" }, lat: 47.54165, lon: -121.83793, day: 8, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Snoqualmie+Falls" },
    { id: "s9-0", kind: "stop", name: { en: "Leavenworth" }, lat: 47.59691, lon: -120.66108, day: 9, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Leavenworth+WA" },
    { id: "s10-0", kind: "stop", name: { en: "Stuart Lake Trailhead" }, lat: 47.52777, lon: -120.82083, day: 10, i: 0, min: 300, link: "https://www.google.com/maps/search/?api=1&query=Stuart+Lake+Trailhead+Leavenworth+WA" },
    { id: "s11-0", kind: "stop", name: { en: "Downtown Redmond" }, lat: 47.67832, lon: -122.12526, day: 11, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Downtown+Redmond+WA" },
    { id: "s11-1", kind: "stop", name: { en: "Bellevue Square" }, lat: 47.61565, lon: -122.20368, day: 11, i: 1, link: "https://www.google.com/maps/search/?api=1&query=Bellevue+Square+Bellevue+WA" },
    { id: "s12-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 12, i: 0, min: 480, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s12-1", kind: "stop", name: { en: "Lake Serene Trailhead" }, lat: 47.80922, lon: -121.57391, day: 12, i: 1, min: 540, link: "https://www.google.com/maps/search/?api=1&query=Lake+Serene+Trailhead+Gold+Bar+WA" },
    { id: "s13-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 13, i: 0, min: 480, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s13-1", kind: "stop", name: { en: "Mount Pilchuck Trailhead" }, lat: 48.07029, lon: -121.81474, day: 13, i: 1, min: 585, link: "https://www.google.com/maps/search/?api=1&query=Mount+Pilchuck+Trailhead+Granite+Falls+WA" },
    { id: "s14-0", kind: "stop", name: { en: "Pine Lake Park" }, lat: 47.58746, lon: -122.03827, day: 14, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Pine+Lake+Park+Sammamish+WA" },
    { id: "s14-1", kind: "stop", name: { en: "Downtown Kirkland" }, lat: 47.67654, lon: -122.20708, day: 14, i: 1, link: "https://www.google.com/maps/search/?api=1&query=Downtown+Kirkland+WA" },
    { id: "s15-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 15, i: 0, min: 450, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s15-1", kind: "stop", name: { en: "Smithbrook Trailhead" }, lat: 47.80234, lon: -121.07723, day: 15, i: 1, min: 540, link: "https://www.google.com/maps/search/?api=1&query=Smithbrook+Trailhead+Lake+Valhalla+WA" },
    { id: "s16-0", kind: "stop", name: { en: "Ballard Locks" }, lat: 47.66602, lon: -122.39775, day: 16, i: 0, link: "https://www.google.com/maps/search/?api=1&query=Ballard+Locks+Seattle" },
    { id: "s16-1", kind: "stop", name: { en: "Gas Works Park" }, lat: 47.6456, lon: -122.33493, day: 16, i: 1, link: "https://www.google.com/maps/search/?api=1&query=Gas+Works+Park+Seattle" },
    { id: "s16-2", kind: "stop", name: { en: "Evans Creek Preserve" }, lat: 47.64282, lon: -122.04817, day: 16, i: 2, link: "https://www.google.com/maps/search/?api=1&query=Evans+Creek+Preserve+Sammamish+WA" },
    { id: "s17-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 17, i: 0, min: 420, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s17-1", kind: "stop", name: { en: "Talapus Lake Trailhead" }, lat: 47.40115, lon: -121.51848, day: 17, i: 1, min: 510, link: "https://www.google.com/maps/search/?api=1&query=Talapus+Lake+Trailhead+North+Bend+WA" },
    { id: "s18-0", kind: "stop", name: { en: "Home" }, lat: 47.66941, lon: -122.12388, day: 18, i: 0, min: 450, link: "https://www.google.com/maps/search/?api=1&query=Redmond+WA" },
    { id: "s18-1", kind: "stop", name: { en: "Seattle-Tacoma Airport" }, lat: 47.44248, lon: -122.3013, day: 18, i: 1, min: 510, link: "https://www.google.com/maps/search/?api=1&query=Seattle-Tacoma+International+Airport" }
  ],
  legs: [
    { day: 1, i: 1, from: "s1-0", to: "s1-1", mode: "drive", min: 35, km: 38, line: [[-122.30099,47.4427],[-122.30188,47.44335],[-122.30196,47.44363],[-122.30184,47.44391],[-122.3007,47.44468],[-122.29824,47.44609],[-122.29785,47.44646],[-122.29773,47.44679],[-122.29774,47.44721],[-122.29793,47.44758],[-122.29838,47.44799],[-122.30073,47.44968],[-122.30115,47.45025],[-122.30114,47.45047],[-122.30092,47.45061],[-122.30046,47.45067],[-122.29597,47.45067],[-122.29534,47.45237],[-122.29021,47.46253],[-122.28996,47.46277],[-122.2897,47.46287],[-122.28518,47.46266],[-122.28399,47.46283],[-122.2833,47.46299],[-122.28232,47.46341],[-122.27997,47.46486],[-122.27892,47.46534],[-122.27782,47.46563],[-122.27671,47.46571],[-122.27566,47.46564],[-122.27403,47.46521],[-122.26769,47.46189],[-122.26625,47.46147],[-122.26523,47.4614],[-122.26434,47.46149],[-122.26351,47.46169],[-122.26135,47.46254],[-122.26055,47.4627],[-122.25979,47.46275],[-122.25836,47.46262],[-122.25538,47.46187],[-122.25396,47.46175],[-122.25283,47.46175],[-122.25093,47.46205],[-122.23826,47.46602],[-122.23639,47.46654],[-122.23513,47.46681],[-122.23384,47.467],[-122.23205,47.46715],[-122.22544,47.46735],[-122.21673,47.46783],[-122.2148,47.46785],[-122.21067,47.46827],[-122.2091,47.4686],[-122.20755,47.46911],[-122.20588,47.46996],[-122.20482,47.4709],[-122.20402,47.47216],[-122.20382,47.47275],[-122.20341,47.47704],[-122.20305,47.478],[-122.2024,47.47882],[-122.20184,47.47931],[-122.19965,47.48077],[-122.19866,47.48161],[-122.19417,47.48641],[-122.19351,47.48747],[-122.19286,47.48933],[-122.19184,47.49082],[-122.19153,47.49187],[-122.19156,47.49264],[-122.19181,47.4934],[-122.19404,47.49685],[-122.19472,47.49806],[-122.19549,47.49971],[-122.19652,47.50239],[-122.19742,47.50526],[-122.19774,47.50713],[-122.19793,47.50906],[-122.1984,47.51867],[-122.19732,47.5296],[-122.19706,47.53109],[-122.19664,47.53264],[-122.19566,47.53508],[-122.19464,47.53697],[-122.19444,47.53786],[-122.19447,47.53873],[-122.19513,47.54123],[-122.1954,47.5432],[-122.19548,47.54758],[-122.19538,47.54862],[-122.19511,47.54974],[-122.19466,47.55071],[-122.19386,47.55197],[-122.18973,47.55645],[-122.18894,47.5575],[-122.18817,47.55887],[-122.18717,47.56134],[-122.18655,47.56365],[-122.186,47.56453],[-122.18536,47.5651],[-122.18442,47.56565],[-122.18198,47.56646],[-122.18075,47.56699],[-122.1795,47.56792],[-122.17891,47.56861],[-122.1747,47.57611],[-122.17436,47.57695],[-122.1741,47.5784],[-122.17413,47.57939],[-122.17432,47.58033],[-122.17502,47.58205],[-122.17591,47.58325],[-122.1777,47.58513],[-122.17888,47.58654],[-122.17946,47.58766],[-122.17965,47.58828],[-122.18038,47.59106],[-122.1805,47.59209],[-122.18044,47.59368],[-122.17975,47.59749],[-122.17982,47.59818],[-122.18005,47.59896],[-122.18067,47.59998],[-122.18113,47.60053],[-122.18462,47.60399],[-122.18628,47.60595],[-122.18757,47.60776],[-122.18825,47.60946],[-122.18842,47.61024],[-122.18852,47.61163],[-122.18854,47.6221],[-122.18803,47.62529],[-122.18799,47.62668],[-122.18811,47.62843],[-122.1877,47.6297],[-122.18791,47.63041],[-122.18785,47.63086],[-122.18744,47.63133],[-122.18691,47.6316],[-122.18658,47.63167],[-122.1839,47.63189],[-122.18169,47.63194],[-122.18032,47.63183],[-122.17856,47.63152],[-122.17309,47.63001],[-122.17142,47.6297],[-122.17014,47.62968],[-122.1641,47.63007],[-122.15746,47.62943],[-122.15595,47.62938],[-122.15415,47.62951],[-122.15162,47.62998],[-122.15016,47.63045],[-122.14938,47.63079],[-122.14564,47.63285],[-122.13784,47.63735],[-122.13633,47.63855],[-122.13531,47.63979],[-122.13455,47.64123],[-122.13428,47.6421],[-122.13415,47.64308],[-122.1342,47.6442],[-122.1345,47.64531],[-122.13703,47.65077],[-122.13761,47.65263],[-122.13766,47.65475],[-122.13716,47.65674],[-122.13637,47.65838],[-122.13374,47.66326],[-122.13257,47.66475],[-122.13071,47.66589],[-122.13027,47.66605],[-122.12953,47.66617],[-122.12887,47.66615],[-122.12833,47.66598],[-122.1281,47.66586],[-122.12761,47.6654],[-122.12732,47.66521],[-122.12713,47.66518],[-122.12698,47.66542],[-122.12675,47.66644],[-122.12692,47.66741],[-122.12723,47.66793],[-122.12768,47.66841],[-122.12916,47.66935],[-122.12918,47.66948],[-122.12901,47.66972],[-122.12695,47.67108],[-122.12468,47.67196],[-122.12437,47.67117],[-122.12404,47.66937]] },
    { day: 2, i: 1, from: "s2-0", to: "s2-1", mode: "drive", min: 83, km: 77.6, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.1236,47.67259],[-122.12237,47.67487],[-122.12162,47.67487],[-122.12166,47.68019],[-122.12198,47.68078],[-122.12438,47.68365],[-122.12586,47.68521],[-122.12676,47.68581],[-122.12897,47.68816],[-122.12947,47.68912],[-122.12974,47.69021],[-122.13012,47.69118],[-122.13012,47.69254],[-122.13035,47.69325],[-122.13069,47.69368],[-122.13194,47.6947],[-122.1322,47.69515],[-122.13222,47.6966],[-122.13191,47.70338],[-122.13175,47.71449],[-122.13208,47.71489],[-122.13322,47.71545],[-122.13357,47.71586],[-122.13472,47.71935],[-122.13566,47.72387],[-122.13586,47.7256],[-122.14009,47.73065],[-122.14025,47.73113],[-122.14051,47.7313],[-122.14124,47.73212],[-122.14199,47.73261],[-122.14194,47.73276],[-122.14227,47.73332],[-122.14211,47.73848],[-122.14227,47.73904],[-122.14276,47.73955],[-122.1458,47.74213],[-122.14871,47.7466],[-122.14909,47.74701],[-122.15227,47.74951],[-122.15253,47.74991],[-122.15265,47.75032],[-122.15271,47.7515],[-122.15387,47.7514],[-122.15562,47.75076],[-122.15618,47.75068],[-122.15882,47.75064],[-122.1592,47.75076],[-122.15974,47.75066],[-122.16109,47.75073],[-122.16147,47.75085],[-122.16249,47.75079],[-122.16324,47.75093],[-122.16466,47.75172],[-122.16514,47.75214],[-122.16529,47.7524],[-122.16539,47.75272],[-122.16531,47.75511],[-122.16543,47.75601],[-122.16526,47.75665],[-122.1644,47.75734],[-122.16424,47.75761],[-122.16388,47.75763],[-122.16323,47.75785],[-122.1621,47.75872],[-122.16067,47.7596],[-122.15947,47.76049],[-122.15844,47.76163],[-122.15768,47.76283],[-122.15729,47.76388],[-122.15606,47.76918],[-122.15533,47.77162],[-122.15398,47.77684],[-122.15341,47.77786],[-122.15269,47.77856],[-122.15175,47.77914],[-122.14793,47.7809],[-122.14728,47.78115],[-122.14688,47.78121],[-122.14558,47.78103],[-122.14378,47.78425],[-122.14338,47.78522],[-122.1432,47.78642],[-122.14333,47.78996],[-122.14335,47.80644],[-122.14328,47.80714],[-122.14302,47.80802],[-122.14071,47.81323],[-122.13559,47.82374],[-122.13507,47.82439],[-122.13449,47.82494],[-122.13112,47.82752],[-122.12968,47.82879],[-122.12878,47.82975],[-122.12762,47.83129],[-122.12551,47.83473],[-122.12282,47.83952],[-122.11681,47.84944],[-122.11661,47.85],[-122.11605,47.85345],[-122.11562,47.85445],[-122.11078,47.85958],[-122.11023,47.86047],[-122.11002,47.86104],[-122.10988,47.86231],[-122.10983,47.87529],[-122.10931,47.89746],[-122.10939,47.89765],[-122.108,47.92783],[-122.10791,47.92831],[-122.10759,47.92903],[-122.10668,47.9301],[-122.10577,47.93073],[-122.10281,47.93214],[-122.10194,47.93275],[-122.10093,47.93368],[-122.10058,47.93515],[-122.1025,47.97331],[-122.10244,47.97382],[-122.10257,47.9743],[-122.1024,47.97457],[-122.10254,47.97482],[-122.10272,47.97681],[-122.10301,47.98283],[-122.10602,48.00091],[-122.10623,48.00254],[-122.10611,48.00288],[-122.10645,48.0036],[-122.10659,48.00435],[-122.10646,48.00468],[-122.10685,48.00579],[-122.10809,48.01305],[-122.10934,48.02146],[-122.10945,48.02245],[-122.10937,48.02264],[-122.11007,48.02764],[-122.11018,48.02789],[-122.09975,48.0287],[-122.09921,48.02869],[-122.09858,48.0288],[-122.09795,48.02869],[-122.09639,48.02896],[-122.08303,48.02998],[-122.08056,48.03009],[-122.08005,48.03005],[-122.07932,48.03015],[-122.07881,48.03003],[-122.0783,48.03014],[-122.07423,48.0303],[-122.05672,48.03233],[-122.05488,48.03279],[-122.05328,48.03351],[-122.04983,48.03599],[-122.04662,48.03878],[-122.04234,48.0428],[-122.0341,48.05015],[-122.03137,48.05317],[-122.03031,48.05415],[-122.01554,48.06728],[-122.01346,48.06905],[-122.01045,48.07114],[-122.00205,48.07856],[-122.00093,48.07934],[-121.99606,48.08169],[-121.99529,48.08194],[-121.99113,48.08296],[-121.99067,48.08313],[-121.99039,48.08314],[-121.99017,48.08306],[-121.98994,48.08314],[-121.98992,48.0833],[-121.99031,48.08357],[-121.99051,48.08388],[-121.99062,48.08431],[-121.99061,48.08578],[-121.9907,48.0862],[-121.9904,48.08656],[-121.99067,48.08735],[-121.99068,48.08774],[-121.99049,48.0886],[-121.99015,48.08912],[-121.9896,48.08965],[-121.98868,48.09017],[-121.98734,48.09055],[-121.98653,48.09063],[-121.98413,48.09066],[-121.98062,48.09133],[-121.98034,48.09128],[-121.98,48.09101],[-121.97917,48.09085],[-121.97877,48.09083],[-121.97799,48.09094],[-121.97714,48.09087],[-121.97442,48.09002],[-121.97335,48.08991],[-121.97282,48.08994],[-121.97189,48.09015],[-121.97137,48.09035],[-121.96911,48.09154],[-121.96839,48.09183],[-121.96577,48.09237],[-121.96318,48.09348],[-121.96237,48.09359],[-121.96158,48.09356],[-121.95923,48.09938],[-121.95871,48.10017],[-121.95787,48.10083],[-121.9572,48.10116],[-121.955,48.10186],[-121.95411,48.10224],[-121.94986,48.10456],[-121.94915,48.10511],[-121.94889,48.10545],[-121.94858,48.10619],[-121.94867,48.10714],[-121.94886,48.10753],[-121.95031,48.10952],[-121.95087,48.11082],[-121.95098,48.11205],[-121.9507,48.11334],[-121.94999,48.11472],[-121.94918,48.11552],[-121.94816,48.11632],[-121.94678,48.11708],[-121.9457,48.11748],[-121.94373,48.11795],[-121.94212,48.1181],[-121.93249,48.11816],[-121.92562,48.11751],[-121.88363,48.11308],[-121.88171,48.11296],[-121.87826,48.11312],[-121.87739,48.11308],[-121.87646,48.11294],[-121.87309,48.11204],[-121.87226,48.11189],[-121.85373,48.10989],[-121.8415,48.1084],[-121.84066,48.10825],[-121.83924,48.10777],[-121.83076,48.10354],[-121.83017,48.1033],[-121.82945,48.10308],[-121.82372,48.10225],[-121.82238,48.10186],[-121.82166,48.10153],[-121.81714,48.09872],[-121.81591,48.09818],[-121.81462,48.09779],[-121.81373,48.09761],[-121.81236,48.09747],[-121.79088,48.09712],[-121.78965,48.09697],[-121.78913,48.0968],[-121.78847,48.09642],[-121.7862,48.09367],[-121.78535,48.09298],[-121.78425,48.0924],[-121.77407,48.08928],[-121.75936,48.08548],[-121.75855,48.08507],[-121.75762,48.08393],[-121.7571,48.08363],[-121.75638,48.08349],[-121.75416,48.08353],[-121.75359,48.08345],[-121.75289,48.08314],[-121.75221,48.08263],[-121.75194,48.08224],[-121.75093,48.07841],[-121.75053,48.07784],[-121.74967,48.07735],[-121.74889,48.07721],[-121.74816,48.07727],[-121.7462,48.0778],[-121.74598,48.0774],[-121.74613,48.07711],[-121.74585,48.0769]] },
    { day: 4, i: 1, from: "s4-0", to: "s4-1", mode: "drive", min: 23, km: 21.4, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.12715,47.67097],[-122.12938,47.66945],[-122.12968,47.66911],[-122.12979,47.66868],[-122.12969,47.66837],[-122.12912,47.66764],[-122.12918,47.6672],[-122.12938,47.66699],[-122.13126,47.66607],[-122.1321,47.66553],[-122.13329,47.66434],[-122.13404,47.66329],[-122.13743,47.65676],[-122.13801,47.65461],[-122.13809,47.65343],[-122.13802,47.6526],[-122.13773,47.65151],[-122.13734,47.65055],[-122.13491,47.64544],[-122.13452,47.64381],[-122.13463,47.64208],[-122.13529,47.6402],[-122.13563,47.6397],[-122.13685,47.63834],[-122.13817,47.63736],[-122.14875,47.63129],[-122.15043,47.63054],[-122.1513,47.63025],[-122.15253,47.62994],[-122.15493,47.6296],[-122.15713,47.62958],[-122.16401,47.63023],[-122.16499,47.63022],[-122.16868,47.62995],[-122.17034,47.63001],[-122.17165,47.63023],[-122.17831,47.63177],[-122.18039,47.63211],[-122.18189,47.63216],[-122.18596,47.63203],[-122.18694,47.63212],[-122.18785,47.63233],[-122.18883,47.6327],[-122.19013,47.63356],[-122.19078,47.63427],[-122.19183,47.63595],[-122.19263,47.63689],[-122.1954,47.63941],[-122.19643,47.64023],[-122.19732,47.6408],[-122.19917,47.64171],[-122.20098,47.64234],[-122.20267,47.64266],[-122.20636,47.6431],[-122.20791,47.64315],[-122.20981,47.64295],[-122.21796,47.64055],[-122.21903,47.64017],[-122.21998,47.63974],[-122.22389,47.63719],[-122.22497,47.63666],[-122.227,47.63612],[-122.2279,47.63601],[-122.22924,47.63598],[-122.23011,47.63604],[-122.23189,47.63629],[-122.24304,47.63838],[-122.27191,47.64287],[-122.28087,47.64452],[-122.28505,47.64484],[-122.28914,47.64501],[-122.29196,47.64524],[-122.29229,47.64534],[-122.2948,47.6455],[-122.29678,47.64545],[-122.29944,47.64528],[-122.30178,47.64493],[-122.30425,47.64482],[-122.30446,47.64486],[-122.30451,47.64507],[-122.30453,47.64641],[-122.30463,47.64677],[-122.30458,47.64902],[-122.31247,47.65299],[-122.31216,47.65332],[-122.31211,47.65376],[-122.31197,47.66127],[-122.30973,47.66125],[-122.30969,47.65745],[-122.30991,47.65728],[-122.30977,47.65718],[-122.30956,47.65725],[-122.30938,47.65719],[-122.30768,47.65605]] },
    { day: 4, i: 2, from: "s4-1", to: "s4-2", mode: "drive", min: 12, km: 8.3, line: [[-122.30768,47.65605],[-122.30973,47.65741],[-122.30954,47.66125],[-122.32286,47.66134],[-122.32295,47.6602],[-122.32286,47.65986],[-122.32286,47.65828],[-122.32265,47.65747],[-122.32259,47.65666],[-122.32271,47.64868],[-122.32323,47.64271],[-122.32333,47.63637],[-122.32376,47.63452],[-122.32472,47.63229],[-122.32532,47.63153],[-122.32766,47.62936],[-122.32817,47.62868],[-122.32855,47.62782],[-122.32871,47.6268],[-122.32864,47.61916],[-122.32885,47.61754],[-122.32925,47.61613],[-122.33045,47.61325],[-122.33063,47.61304],[-122.3314,47.61105],[-122.33909,47.60783],[-122.34,47.60885],[-122.34054,47.60867],[-122.34156,47.60929]] },
    { day: 5, i: 1, from: "s5-0", to: "s5-1", mode: "drive", min: 66, km: 80.1, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.12715,47.67097],[-122.12938,47.66945],[-122.12968,47.66911],[-122.12979,47.66881],[-122.12975,47.66849],[-122.12908,47.66752],[-122.12926,47.66708],[-122.13126,47.66607],[-122.1321,47.66553],[-122.13329,47.66434],[-122.13404,47.66329],[-122.13743,47.65676],[-122.13801,47.65461],[-122.13807,47.65399],[-122.13802,47.6526],[-122.13773,47.65151],[-122.13491,47.64544],[-122.13468,47.64468],[-122.13449,47.64322],[-122.13463,47.64208],[-122.1349,47.64122],[-122.13529,47.6402],[-122.13615,47.63904],[-122.13708,47.63815],[-122.13828,47.63741],[-122.13981,47.63672],[-122.14291,47.63667],[-122.14302,47.63666],[-122.1431,47.63637],[-122.14329,47.62017],[-122.14303,47.61164],[-122.14309,47.60366],[-122.1426,47.60113],[-122.14276,47.596],[-122.14286,47.58264],[-122.14271,47.58205],[-122.1424,47.58159],[-122.14141,47.58083],[-122.14039,47.57958],[-122.14022,47.57901],[-122.14029,47.5783],[-122.14015,47.57723],[-122.13867,47.57722],[-122.13851,47.57727],[-122.13783,47.57797],[-122.13726,47.57825],[-122.1368,47.57831],[-122.13526,47.57829],[-122.13373,47.57814],[-122.13291,47.57798],[-122.13013,47.57725],[-122.1291,47.57689],[-122.1059,47.5686],[-122.10418,47.56776],[-122.08756,47.55855],[-122.07028,47.55186],[-122.05568,47.54626],[-122.05471,47.54594],[-122.05303,47.54554],[-122.0523,47.54544],[-122.04674,47.54489],[-122.0456,47.54465],[-122.044,47.54416],[-122.03792,47.54129],[-122.03688,47.54073],[-122.03577,47.54],[-122.03484,47.53928],[-122.03395,47.53841],[-122.02975,47.53363],[-122.02906,47.53305],[-122.02819,47.53251],[-122.02691,47.53199],[-122.02533,47.53166],[-122.0241,47.53155],[-122.02287,47.53161],[-122.0214,47.53186],[-122.02042,47.53217],[-122.01948,47.53258],[-122.01394,47.53559],[-122.01291,47.53595],[-122.01123,47.53636],[-122.01024,47.53649],[-122.00929,47.53652],[-122.00748,47.53638],[-122.00592,47.536],[-122.00047,47.53359],[-121.99715,47.53249],[-121.99356,47.53165],[-121.99219,47.53142],[-121.98952,47.53112],[-121.98267,47.53078],[-121.9815,47.53085],[-121.98023,47.53107],[-121.97885,47.5315],[-121.97779,47.532],[-121.97671,47.53275],[-121.9749,47.53434],[-121.9739,47.53496],[-121.97309,47.5353],[-121.9722,47.53557],[-121.97034,47.53581],[-121.96924,47.53577],[-121.96778,47.53553],[-121.9618,47.53359],[-121.9594,47.53303],[-121.94719,47.53181],[-121.94563,47.53158],[-121.94378,47.53098],[-121.94251,47.53029],[-121.94179,47.52973],[-121.94097,47.52885],[-121.937,47.52361],[-121.9363,47.52289],[-121.93518,47.5221],[-121.93385,47.52149],[-121.93047,47.52053],[-121.92914,47.52005],[-121.92098,47.51658],[-121.91133,47.51152],[-121.90983,47.51055],[-121.90704,47.50832],[-121.90566,47.50741],[-121.90467,47.50694],[-121.90319,47.50642],[-121.90206,47.50615],[-121.90085,47.50597],[-121.89887,47.5059],[-121.89719,47.50604],[-121.86737,47.51102],[-121.86478,47.51118],[-121.85815,47.51097],[-121.85601,47.51112],[-121.8551,47.51131],[-121.84433,47.51421],[-121.84295,47.51449],[-121.84113,47.51463],[-121.83971,47.51459],[-121.83829,47.5144],[-121.83685,47.51406],[-121.83564,47.51364],[-121.83478,47.51324],[-121.83308,47.51213],[-121.82151,47.50187],[-121.81383,47.4955],[-121.81288,47.49495],[-121.81156,47.49436],[-121.80151,47.49105],[-121.79959,47.49019],[-121.79773,47.48906],[-121.79596,47.48755],[-121.78437,47.47599],[-121.78296,47.47493],[-121.78145,47.47417],[-121.78046,47.47382],[-121.77922,47.47349],[-121.77766,47.47325],[-121.77664,47.47319],[-121.74489,47.47327],[-121.74294,47.47322],[-121.74126,47.47303],[-121.73948,47.4726],[-121.73064,47.46995],[-121.7189,47.4656],[-121.71648,47.46477],[-121.71291,47.4639],[-121.70947,47.46321],[-121.70856,47.46294],[-121.70708,47.46236],[-121.70573,47.46156],[-121.70499,47.46098],[-121.70382,47.45971],[-121.70319,47.45862],[-121.70296,47.45794],[-121.70249,47.45529],[-121.70216,47.45424],[-121.70068,47.45088],[-121.70008,47.44987],[-121.69928,47.44886],[-121.69762,47.44739],[-121.69611,47.44643],[-121.6945,47.44567],[-121.69207,47.44472],[-121.69041,47.44398],[-121.68905,47.4436],[-121.68742,47.44332],[-121.68571,47.44331],[-121.68068,47.44383],[-121.67928,47.44383],[-121.67771,47.44368],[-121.67336,47.44299],[-121.67183,47.44286],[-121.6706,47.44287],[-121.66599,47.44312],[-121.6648,47.44312],[-121.6627,47.44294],[-121.66112,47.44269],[-121.65942,47.44228],[-121.65708,47.44145],[-121.64275,47.4346],[-121.64119,47.43373],[-121.63737,47.43136],[-121.635,47.43027],[-121.63435,47.43006],[-121.63282,47.42962],[-121.63162,47.42941],[-121.62264,47.42843],[-121.62086,47.42842],[-121.6175,47.42882],[-121.6158,47.42894],[-121.61485,47.42892],[-121.61402,47.4288],[-121.61314,47.42863],[-121.60407,47.42558],[-121.60307,47.42534],[-121.5988,47.42482],[-121.59788,47.42458],[-121.59612,47.42386],[-121.59493,47.42302],[-121.59195,47.42051],[-121.5878,47.41808],[-121.58712,47.41747],[-121.58648,47.41671],[-121.58475,47.41399],[-121.58424,47.41339],[-121.5834,47.41274],[-121.58052,47.41127],[-121.57582,47.40909],[-121.57427,47.40792],[-121.57314,47.4069],[-121.57164,47.40585],[-121.57022,47.40528],[-121.56932,47.40503],[-121.56102,47.40351],[-121.56012,47.40324],[-121.55814,47.40246],[-121.55141,47.39868],[-121.54983,47.39807],[-121.54831,47.39774],[-121.54279,47.39726],[-121.52756,47.39511],[-121.52484,47.395],[-121.51932,47.3951],[-121.51758,47.3952],[-121.51303,47.39587],[-121.51171,47.39599],[-121.50508,47.39614],[-121.49154,47.39685],[-121.48934,47.39689],[-121.4869,47.3968],[-121.48342,47.39641],[-121.48048,47.39582],[-121.47775,47.39506],[-121.47253,47.39316],[-121.47079,47.39284],[-121.46987,47.39279],[-121.46787,47.39291],[-121.46633,47.39325],[-121.45867,47.39556],[-121.45772,47.39577],[-121.45013,47.39698],[-121.4487,47.39736],[-121.44718,47.39806],[-121.44654,47.3985],[-121.44454,47.40036],[-121.44336,47.40186],[-121.44203,47.40422],[-121.4391,47.40985],[-121.43787,47.41324],[-121.43323,47.41952],[-121.43241,47.42112],[-121.43145,47.42404],[-121.43112,47.42455],[-121.43056,47.42507],[-121.42956,47.42568],[-121.42607,47.42712],[-121.42238,47.42823],[-121.42113,47.42843],[-121.42062,47.42845],[-121.41918,47.42814],[-121.41827,47.4277],[-121.41678,47.42668],[-121.41571,47.4264],[-121.41528,47.42784],[-121.41551,47.42822],[-121.41606,47.4285],[-121.41634,47.42876],[-121.4165,47.42985],[-121.41758,47.43141],[-121.41742,47.43402],[-121.41759,47.43436],[-121.41832,47.43488],[-121.41846,47.43514],[-121.41886,47.43784],[-121.41961,47.43895],[-121.42039,47.43976],[-121.42081,47.44036],[-121.42256,47.44184],[-121.42306,47.44236],[-121.42319,47.44291],[-121.42281,47.44413],[-121.42354,47.44542]] },
    { day: 5, i: 2, from: "s5-1", to: "s5-2", mode: "walk", min: 150, line: [[-121.42353,47.44542],[-121.44836,47.4685]] },
    { day: 6, i: 1, from: "s6-0", to: "s6-1", mode: "drive", min: 20, km: 14.6, line: [[-122.08117,47.69344],[-122.08161,47.69333],[-122.08159,47.69306],[-122.07975,47.69238],[-122.07897,47.69244],[-122.07944,47.69188],[-122.07993,47.69163],[-122.08657,47.68972],[-122.08708,47.68949],[-122.08725,47.68923],[-122.08251,47.6886],[-122.0804,47.68802],[-122.08011,47.68776],[-122.07961,47.68777],[-122.07799,47.68756],[-122.07729,47.68759],[-122.07405,47.68849],[-122.07284,47.6887],[-122.0699,47.68876],[-122.06511,47.68864],[-122.06263,47.68866],[-122.05976,47.68939],[-122.0591,47.68963],[-122.05844,47.69007],[-122.05778,47.69084],[-122.05737,47.69118],[-122.05664,47.69152],[-122.05581,47.69178],[-122.02986,47.69901],[-122.02708,47.69972],[-122.01824,47.70224],[-122.01721,47.7024],[-122.01629,47.7024],[-122.01299,47.70189],[-122.01208,47.70194],[-122.01043,47.70227],[-122.00917,47.70236],[-122.00821,47.70229],[-122.00666,47.70199],[-122.00504,47.70204],[-122.00423,47.70238],[-122.00424,47.70306],[-122.00385,47.70363],[-122.00388,47.70465],[-122.00358,47.70474],[-122.00344,47.70469],[-122.00248,47.70314],[-122.00224,47.70213],[-122.00195,47.70153],[-121.99981,47.69826],[-121.99763,47.69623],[-121.98811,47.68664],[-121.98747,47.68577],[-121.98634,47.68382],[-121.98567,47.68114],[-121.98533,47.68048],[-121.9805,47.67589],[-121.9795,47.67454],[-121.97887,47.674],[-121.97818,47.67369],[-121.97744,47.67352],[-121.96275,47.67331],[-121.96251,47.67414],[-121.96293,47.67594],[-121.96289,47.67685],[-121.96274,47.67717],[-121.9622,47.6775],[-121.9609,47.67785],[-121.95937,47.67874],[-121.95823,47.67898],[-121.95777,47.67894],[-121.95597,47.67844],[-121.95526,47.67816],[-121.95439,47.67769],[-121.95306,47.67668],[-121.95316,47.6765],[-121.95284,47.67592],[-121.95281,47.6757]] },
    { day: 6, i: 2, from: "s6-1", to: "s6-2", mode: "drive", min: 8, km: 5.1, line: [[-121.95281,47.6757],[-121.95273,47.67543],[-121.95254,47.67524],[-121.95252,47.67487],[-121.95205,47.67456],[-121.95162,47.67467],[-121.95084,47.67511],[-121.94749,47.6728],[-121.94541,47.6718],[-121.94472,47.6716],[-121.94421,47.67159],[-121.9407,47.67216],[-121.93976,47.67216],[-121.93795,47.67186],[-121.93135,47.67182],[-121.93044,47.67165],[-121.92962,47.67117],[-121.9282,47.66979],[-121.92762,47.66879],[-121.92721,47.66732],[-121.92696,47.66683],[-121.92649,47.66632],[-121.92609,47.66609],[-121.91314,47.66263],[-121.91199,47.66241],[-121.90938,47.66238],[-121.90777,47.6677],[-121.90843,47.67072],[-121.9084,47.67134],[-121.90818,47.67186],[-121.90844,47.67193]] },
    { day: 7, i: 1, from: "s7-0", to: "s7-1", mode: "drive", min: 176, km: 174.5, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.12715,47.67097],[-122.12938,47.66945],[-122.12968,47.66911],[-122.12979,47.66868],[-122.12969,47.66837],[-122.12912,47.66764],[-122.12918,47.6672],[-122.12938,47.66699],[-122.13126,47.66607],[-122.1321,47.66553],[-122.13329,47.66434],[-122.13404,47.66329],[-122.13743,47.65676],[-122.13801,47.65461],[-122.13809,47.65343],[-122.13802,47.6526],[-122.13773,47.65151],[-122.13734,47.65055],[-122.13491,47.64544],[-122.13457,47.6442],[-122.13449,47.64322],[-122.13463,47.64208],[-122.13529,47.6402],[-122.13615,47.63904],[-122.13665,47.63853],[-122.13817,47.63736],[-122.14875,47.63129],[-122.15043,47.63054],[-122.15197,47.63007],[-122.15332,47.6298],[-122.15567,47.62955],[-122.15713,47.62958],[-122.16401,47.63023],[-122.16499,47.63022],[-122.16868,47.62995],[-122.1698,47.62997],[-122.17124,47.63014],[-122.17831,47.63177],[-122.18039,47.63211],[-122.18189,47.63216],[-122.18564,47.63203],[-122.18694,47.63212],[-122.18837,47.63251],[-122.18925,47.63309],[-122.18946,47.63346],[-122.18927,47.63373],[-122.18871,47.63384],[-122.18844,47.63375],[-122.18817,47.63355],[-122.18806,47.63322],[-122.18857,47.63003],[-122.18887,47.6267],[-122.18895,47.61523],[-122.18883,47.61159],[-122.18847,47.60938],[-122.18785,47.60771],[-122.1874,47.60696],[-122.18636,47.60556],[-122.18281,47.60151],[-122.18206,47.60032],[-122.18173,47.59902],[-122.18137,47.59207],[-122.18117,47.59106],[-122.18061,47.58959],[-122.17926,47.58672],[-122.17874,47.58593],[-122.17642,47.58332],[-122.17525,47.58107],[-122.17472,47.57923],[-122.17466,47.57823],[-122.17479,47.57688],[-122.17496,47.57626],[-122.1754,47.57539],[-122.17676,47.57317],[-122.17857,47.56979],[-122.1797,47.56847],[-122.18077,47.56757],[-122.18184,47.56696],[-122.18399,47.56617],[-122.18528,47.56556],[-122.18589,47.56513],[-122.18657,47.56448],[-122.18702,47.56372],[-122.18757,47.5616],[-122.18873,47.55917],[-122.19252,47.55384],[-122.1938,47.55249],[-122.19462,47.55132],[-122.19516,47.55029],[-122.19553,47.54918],[-122.19578,47.54749],[-122.19575,47.54328],[-122.19565,47.54207],[-122.19484,47.53874],[-122.19478,47.5378],[-122.19512,47.53684],[-122.19657,47.53471],[-122.19715,47.53368],[-122.19766,47.53232],[-122.19787,47.53147],[-122.19803,47.53014],[-122.19817,47.52529],[-122.19871,47.51829],[-122.19864,47.51684],[-122.19805,47.50809],[-122.19781,47.50614],[-122.19745,47.50452],[-122.1965,47.5017],[-122.19522,47.49867],[-122.19393,47.49631],[-122.1919,47.49309],[-122.19172,47.49218],[-122.19191,47.49115],[-122.1922,47.49059],[-122.19302,47.48948],[-122.19378,47.48739],[-122.19444,47.48639],[-122.19932,47.48131],[-122.20238,47.47919],[-122.20298,47.47861],[-122.20334,47.4781],[-122.20372,47.47708],[-122.20391,47.47377],[-122.20406,47.47271],[-122.2046,47.4716],[-122.20557,47.47065],[-122.20659,47.46996],[-122.20773,47.46938],[-122.20896,47.46898],[-122.21018,47.46875],[-122.21488,47.46823],[-122.21659,47.46843],[-122.21706,47.46842],[-122.21893,47.46809],[-122.21927,47.46815],[-122.21953,47.46828],[-122.21963,47.46865],[-122.21927,47.46894],[-122.21873,47.46893],[-122.21832,47.46864],[-122.21812,47.46814],[-122.2182,47.46448],[-122.21806,47.46191],[-122.21584,47.45371],[-122.21562,47.45264],[-122.21551,47.45108],[-122.21558,47.44988],[-122.2158,47.44867],[-122.22043,47.43056],[-122.22144,47.42624],[-122.2215,47.42393],[-122.22043,47.40771],[-122.22052,47.40644],[-122.2207,47.40569],[-122.22118,47.4045],[-122.22186,47.40343],[-122.22264,47.40254],[-122.22397,47.4014],[-122.24059,47.39024],[-122.24216,47.38909],[-122.24352,47.38765],[-122.2443,47.38623],[-122.24461,47.38522],[-122.24473,47.38402],[-122.24466,47.37935],[-122.24427,47.37469],[-122.24474,47.36702],[-122.24527,47.31629],[-122.24545,47.3152],[-122.24581,47.3139],[-122.24672,47.31188],[-122.25672,47.29658],[-122.25733,47.2954],[-122.25779,47.29425],[-122.25833,47.29192],[-122.25845,47.28987],[-122.25852,47.27934],[-122.25869,47.27483],[-122.25905,47.27341],[-122.26156,47.26734],[-122.26181,47.26651],[-122.26193,47.26538],[-122.26168,47.26362],[-122.25972,47.25696],[-122.25557,47.24351],[-122.24843,47.22742],[-122.24773,47.22523],[-122.24747,47.22406],[-122.24728,47.22203],[-122.24726,47.20886],[-122.24742,47.20802],[-122.24785,47.20703],[-122.24868,47.20599],[-122.24968,47.20512],[-122.25092,47.20439],[-122.25256,47.20378],[-122.26099,47.20135],[-122.26297,47.2009],[-122.26434,47.20077],[-122.26573,47.20084],[-122.26907,47.2013],[-122.27198,47.20183],[-122.27295,47.2022],[-122.27481,47.20351],[-122.27575,47.2038],[-122.27699,47.20377],[-122.27797,47.2034],[-122.27853,47.20295],[-122.27909,47.20209],[-122.28194,47.19755],[-122.28238,47.19645],[-122.28267,47.1943],[-122.28328,47.18417],[-122.28342,47.18359],[-122.2838,47.18289],[-122.28474,47.18191],[-122.28538,47.18149],[-122.28638,47.18102],[-122.28741,47.18074],[-122.28825,47.18061],[-122.29224,47.18031],[-122.29338,47.18006],[-122.2942,47.17977],[-122.29527,47.17919],[-122.29625,47.17834],[-122.29675,47.17757],[-122.29702,47.17679],[-122.29684,47.16789],[-122.29721,47.16498],[-122.29861,47.16161],[-122.29447,47.16073],[-122.29364,47.16026],[-122.29313,47.15963],[-122.293,47.15908],[-122.29295,47.15015],[-122.29301,47.12976],[-122.29333,47.11337],[-122.29347,47.11036],[-122.29342,47.10514],[-122.29354,47.10331],[-122.29346,47.10192],[-122.29372,47.08461],[-122.2938,47.08187],[-122.2947,47.06731],[-122.29479,47.05308],[-122.29582,47.03535],[-122.29624,47.02257],[-122.29646,47.01141],[-122.29646,47.0089],[-122.29624,47.00421],[-122.29553,46.99487],[-122.29759,46.9831],[-122.29795,46.98007],[-122.29777,46.96546],[-122.29728,46.95377],[-122.29714,46.95301],[-122.29684,46.95235],[-122.29595,46.95135],[-122.28696,46.94499],[-122.28237,46.94238],[-122.28189,46.94194],[-122.281,46.94087],[-122.28073,46.9404],[-122.28065,46.93982],[-122.2808,46.9393],[-122.2811,46.93889],[-122.28231,46.93794],[-122.28272,46.93751],[-122.28367,46.93548],[-122.28366,46.93513],[-122.2835,46.93469],[-122.28239,46.9332],[-122.28194,46.93205],[-122.28135,46.92678],[-122.28155,46.92575],[-122.28213,46.92499],[-122.28784,46.92071],[-122.28971,46.91908],[-122.29036,46.9181],[-122.29199,46.9148],[-122.29692,46.9086],[-122.29764,46.9074],[-122.29779,46.9067],[-122.2978,46.9058],[-122.29773,46.89333],[-122.29807,46.89231],[-122.2996,46.88984],[-122.30019,46.88854],[-122.30063,46.88665],[-122.30072,46.88403],[-122.30122,46.88088],[-122.30138,46.88041],[-122.30169,46.87993],[-122.3025,46.87902],[-122.30268,46.87837],[-122.30262,46.8781],[-122.30235,46.87771],[-122.2983,46.87429],[-122.29755,46.87388],[-122.29636,46.87362],[-122.29443,46.8737],[-122.29267,46.87405],[-122.29205,46.87433],[-122.29076,46.87539],[-122.29006,46.87569],[-122.28927,46.87586],[-122.27552,46.87688],[-122.27442,46.87691],[-122.27377,46.87678],[-122.27222,46.87603],[-122.27068,46.87557],[-122.2702,46.87535],[-122.26862,46.87397],[-122.26579,46.87197],[-122.26546,46.87134],[-122.26542,46.86679],[-122.25939,46.86488],[-122.25855,46.86473],[-122.25444,46.86434],[-122.25369,46.86419],[-122.25289,46.86385],[-122.25168,46.8631],[-122.25089,46.8624],[-122.25076,46.86203],[-122.25083,46.86163],[-122.25121,46.86122],[-122.2532,46.85961],[-122.25472,46.85758],[-122.25547,46.85719],[-122.25773,46.85645],[-122.25996,46.85595],[-122.26147,46.85549],[-122.26284,46.85521],[-122.26343,46.85499],[-122.26397,46.85462],[-122.26449,46.85378],[-122.2649,46.8534],[-122.26786,46.85243],[-122.26862,46.85199],[-122.27031,46.85071],[-122.27067,46.85025],[-122.27092,46.84894],[-122.27062,46.8483],[-122.27029,46.84803],[-122.26949,46.84761],[-122.26874,46.84734],[-122.26752,46.84716],[-122.26685,46.84698],[-122.2637,46.84552],[-122.26305,46.84535],[-122.26245,46.84528],[-122.2606,46.84545],[-122.25864,46.84585],[-122.25775,46.84618],[-122.25331,46.84819],[-122.25224,46.84838],[-122.25151,46.84825],[-122.25074,46.84784],[-122.24909,46.84592],[-122.24772,46.84186],[-122.24778,46.84127],[-122.24811,46.84072],[-122.25095,46.83845],[-122.25137,46.83801],[-122.25161,46.83754],[-122.25169,46.83698],[-122.25124,46.8346],[-122.25149,46.8323],[-122.25295,46.82801],[-122.25352,46.82704],[-122.25411,46.82645],[-122.25492,46.8259],[-122.26436,46.8211],[-122.26537,46.82033],[-122.26598,46.81958],[-122.26633,46.81874],[-122.2664,46.81804],[-122.26651,46.8073],[-122.26666,46.80656],[-122.26709,46.80575],[-122.26787,46.80493],[-122.27287,46.80126],[-122.27357,46.80086],[-122.27512,46.80026],[-122.27538,46.79997],[-122.274,46.7996],[-122.27336,46.79927],[-122.27292,46.79893],[-122.27234,46.79831],[-122.26944,46.7946],[-122.26888,46.794],[-122.26797,46.79327],[-122.25493,46.78584],[-122.25324,46.78512],[-122.2513,46.78459],[-122.23201,46.7804],[-122.23019,46.77959],[-122.22488,46.77682],[-122.21821,46.77396],[-122.21409,46.77196],[-122.21192,46.77128],[-122.20924,46.77074],[-122.20693,46.76998],[-122.19735,46.76812],[-122.19659,46.76777],[-122.19586,46.76729],[-122.19522,46.76663],[-122.19405,46.76514],[-122.1932,46.76377],[-122.19275,46.7634],[-122.19203,46.76316],[-122.19113,46.76318],[-122.18683,46.76417],[-122.18602,46.76425],[-122.18529,46.76422],[-122.18197,46.76361],[-122.1585,46.76096],[-122.12957,46.75562],[-122.11119,46.75351],[-122.10991,46.75346],[-122.10844,46.75351],[-122.10739,46.75363],[-122.09471,46.75581],[-122.09317,46.75598],[-122.05828,46.75649],[-122.05708,46.75662],[-122.05564,46.75688],[-122.04975,46.7585],[-122.04863,46.75872],[-122.0414,46.75968],[-122.03791,46.76002],[-122.03628,46.75993],[-122.03476,46.75967],[-122.02461,46.75717],[-122.02375,46.75703],[-122.02247,46.75694],[-122.00247,46.75698],[-121.98511,46.7573],[-121.97609,46.75726],[-121.97494,46.75707],[-121.97241,46.75606],[-121.97114,46.75575],[-121.97023,46.75567],[-121.96832,46.75584],[-121.96751,46.75577],[-121.96536,46.75532],[-121.96403,46.75515],[-121.96281,46.75511],[-121.96111,46.75521],[-121.95928,46.75561],[-121.95817,46.75575],[-121.953,46.75546],[-121.95118,46.75549],[-121.94955,46.7554],[-121.94727,46.75501],[-121.94515,46.75435],[-121.94393,46.75371],[-121.9416,46.75199],[-121.94029,46.75147],[-121.93102,46.75023],[-121.92791,46.74954],[-121.92722,46.74931],[-121.92676,46.74902],[-121.92604,46.74839],[-121.92448,46.74674],[-121.92379,46.74546],[-121.9235,46.74399],[-121.92314,46.74343],[-121.92274,46.74308],[-121.92217,46.74274],[-121.91851,46.74122],[-121.91677,46.74102],[-121.91485,46.74069],[-121.91431,46.74035],[-121.91315,46.73995],[-121.9128,46.73976],[-121.91179,46.73881],[-121.91136,46.73866],[-121.9107,46.7386],[-121.90979,46.7388],[-121.90808,46.73959],[-121.9065,46.73989],[-121.90579,46.74041],[-121.9054,46.74059],[-121.90404,46.74093],[-121.89978,46.74237],[-121.89918,46.74231],[-121.89597,46.74127],[-121.89434,46.74087],[-121.8937,46.74086],[-121.89034,46.74114],[-121.88998,46.7412],[-121.88803,46.74193],[-121.88718,46.742],[-121.88668,46.74165],[-121.88648,46.7413],[-121.8861,46.74101],[-121.88501,46.74061],[-121.8824,46.74034],[-121.88186,46.74013],[-121.88061,46.73939],[-121.8789,46.73896],[-121.87831,46.73859],[-121.87799,46.73797],[-121.87691,46.73649],[-121.87624,46.73571],[-121.87488,46.73485],[-121.87355,46.73429],[-121.87211,46.73393],[-121.87149,46.7339],[-121.87111,46.73398],[-121.87071,46.73409],[-121.87023,46.73444],[-121.86975,46.73465],[-121.86478,46.73584],[-121.86093,46.73573],[-121.85778,46.73637],[-121.85718,46.73639],[-121.85277,46.73548],[-121.84999,46.7353],[-121.84811,46.7348],[-121.84735,46.73473],[-121.84606,46.73485],[-121.84533,46.73475],[-121.84371,46.73495],[-121.84099,46.73481],[-121.83997,46.73461],[-121.83941,46.73444],[-121.83865,46.73408],[-121.83846,46.73388],[-121.83831,46.73288],[-121.83806,46.73209],[-121.83789,46.73189],[-121.83698,46.73165],[-121.83517,46.73164],[-121.83476,46.73158],[-121.83403,46.73128],[-121.83348,46.7307],[-121.83312,46.73056],[-121.83248,46.7307],[-121.83224,46.73098],[-121.83213,46.73215],[-121.83145,46.73342],[-121.83142,46.73371],[-121.83162,46.73413],[-121.83156,46.73437],[-121.83047,46.73517],[-121.83028,46.73539],[-121.83019,46.73605],[-121.82996,46.73633],[-121.82953,46.7366],[-121.82853,46.73793],[-121.82757,46.73877],[-121.82706,46.73944],[-121.82484,46.74084],[-121.82443,46.74123],[-121.82368,46.74218],[-121.82308,46.74271],[-121.82269,46.7433],[-121.82187,46.74415],[-121.82095,46.74533],[-121.81668,46.74933],[-121.81623,46.74953],[-121.81427,46.74958],[-121.81378,46.74966],[-121.81316,46.74992],[-121.81283,46.75021],[-121.81228,46.75113],[-121.81229,46.75183],[-121.81146,46.75303],[-121.81149,46.75317],[-121.81176,46.75339],[-121.81206,46.75345],[-121.81296,46.75345],[-121.81313,46.75363],[-121.81301,46.75389],[-121.81279,46.75399],[-121.81198,46.75395],[-121.81112,46.75416],[-121.81085,46.75416],[-121.81058,46.75395],[-121.8106,46.75344],[-121.81042,46.75317],[-121.81017,46.75301],[-121.80941,46.75277],[-121.80878,46.75281],[-121.80752,46.75335],[-121.80699,46.75386],[-121.80659,46.75457],[-121.80619,46.75549],[-121.80604,46.75613],[-121.8057,46.75675],[-121.80573,46.75754],[-121.80526,46.75961],[-121.8046,46.76049],[-121.80316,46.76189],[-121.80218,46.76238],[-121.80061,46.76352],[-121.80025,46.76357],[-121.79924,46.76342],[-121.79862,46.76351],[-121.79605,46.76459],[-121.79466,46.76485],[-121.79411,46.76503],[-121.79368,46.76529],[-121.79297,46.76597],[-121.79243,46.76637],[-121.79203,46.76649],[-121.79141,46.76652],[-121.79111,46.76661],[-121.79082,46.76693],[-121.79083,46.76713],[-121.79215,46.76896],[-121.7922,46.76922],[-121.79212,46.76952],[-121.79141,46.77017],[-121.79121,46.77075],[-121.79103,46.77095],[-121.79041,46.7712],[-121.78913,46.7712],[-121.78775,46.77078],[-121.78711,46.7709],[-121.78651,46.77121],[-121.78598,46.77162],[-121.78554,46.77293],[-121.78516,46.77328],[-121.78322,46.77387],[-121.78234,46.77391],[-121.7821,46.77403],[-121.78208,46.77429],[-121.78221,46.77442],[-121.78246,46.77451],[-121.78269,46.77449],[-121.78411,46.77403],[-121.78443,46.7741],[-121.78455,46.77428],[-121.78445,46.77451],[-121.78357,46.77497],[-121.78275,46.77564],[-121.78229,46.77576],[-121.78149,46.77577],[-121.78123,46.77598],[-121.78133,46.77626],[-121.78184,46.77644],[-121.78214,46.77666],[-121.78241,46.77764],[-121.78286,46.778],[-121.78343,46.77809],[-121.78474,46.77784],[-121.78749,46.77711],[-121.78802,46.77678],[-121.78831,46.77685],[-121.78828,46.77705],[-121.78733,46.77728],[-121.78264,46.77898],[-121.7817,46.77965],[-121.7795,46.78086],[-121.77909,46.7808],[-121.77846,46.78021],[-121.7773,46.77974],[-121.77549,46.77953],[-121.77442,46.77959],[-121.7722,46.77989],[-121.77117,46.78014],[-121.77015,46.78049],[-121.76703,46.78177],[-121.76454,46.78256],[-121.76391,46.7827],[-121.76318,46.78259],[-121.76284,46.78239],[-121.76168,46.78136],[-121.7615,46.7811],[-121.76147,46.78087],[-121.76183,46.7803],[-121.76377,46.77849],[-121.765,46.77773],[-121.76876,46.77497],[-121.76971,46.77439],[-121.7709,46.77392],[-121.77302,46.77327],[-121.7744,46.77275],[-121.77551,46.77252],[-121.7765,46.77205],[-121.77665,46.7719],[-121.77651,46.77129],[-121.77594,46.77062],[-121.77397,46.76964],[-121.77336,46.76957],[-121.7719,46.76984],[-121.7711,46.76991],[-121.77015,46.77024],[-121.76878,46.77087],[-121.76728,46.77134],[-121.76666,46.77168],[-121.76599,46.77269],[-121.76366,46.77391],[-121.76342,46.77414],[-121.76324,46.77452],[-121.76283,46.77615],[-121.76241,46.77665],[-121.76082,46.77795],[-121.75948,46.77842],[-121.75847,46.7784],[-121.75797,46.77817],[-121.75786,46.77794],[-121.75803,46.77741],[-121.75799,46.7772],[-121.75705,46.7761],[-121.75676,46.77593],[-121.75612,46.77591],[-121.75446,46.77643],[-121.754,46.77649],[-121.7537,46.77645],[-121.7534,46.77633],[-121.75324,46.77616],[-121.75291,46.77535],[-121.75103,46.77384],[-121.75068,46.77374],[-121.75032,46.77377],[-121.74938,46.77408],[-121.74603,46.77582],[-121.74572,46.77614],[-121.74566,46.77666],[-121.74535,46.7771],[-121.74297,46.77825],[-121.74286,46.77839],[-121.74289,46.77855],[-121.74308,46.77869],[-121.74336,46.77871],[-121.74361,46.77859],[-121.74454,46.77783],[-121.74485,46.77778],[-121.74508,46.77789],[-121.74504,46.77815],[-121.74361,46.77916],[-121.74241,46.77948],[-121.74165,46.77953],[-121.74123,46.77942],[-121.74033,46.77899],[-121.73995,46.77896],[-121.73953,46.77912],[-121.73937,46.77953],[-121.73958,46.77983],[-121.74002,46.77998],[-121.74214,46.78013],[-121.74318,46.7801],[-121.7449,46.77962],[-121.74753,46.77839],[-121.74808,46.77828],[-121.74845,46.77834],[-121.74882,46.77857],[-121.74893,46.77898],[-121.74875,46.77929],[-121.74792,46.77992],[-121.74763,46.78027],[-121.74758,46.78071],[-121.74769,46.78108],[-121.74801,46.78142],[-121.74929,46.7821],[-121.75048,46.7824],[-121.75076,46.78254],[-121.75101,46.78291],[-121.7509,46.78325],[-121.75044,46.78352],[-121.7498,46.78349],[-121.74946,46.78333],[-121.74889,46.78258],[-121.74845,46.78228],[-121.74661,46.78151],[-121.74606,46.78142],[-121.74575,46.78146],[-121.74509,46.78175],[-121.74482,46.78217],[-121.74476,46.78465],[-121.74458,46.78496],[-121.74435,46.78513],[-121.74388,46.78521],[-121.74351,46.78515],[-121.74322,46.78495],[-121.74271,46.78409],[-121.74229,46.78374],[-121.74158,46.78341],[-121.74074,46.78332],[-121.74026,46.78342],[-121.73988,46.78367],[-121.73975,46.78395],[-121.7397,46.7846],[-121.73959,46.78476],[-121.73803,46.78556],[-121.73763,46.78566],[-121.73721,46.78566],[-121.73504,46.78533],[-121.73492,46.7859],[-121.73502,46.78606],[-121.73536,46.78602],[-121.73595,46.78606]] },
    { day: 12, i: 1, from: "s12-0", to: "s12-1", mode: "drive", min: 67, km: 66, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.1236,47.67259],[-122.12237,47.67487],[-122.12162,47.67487],[-122.12166,47.68019],[-122.12198,47.68078],[-122.12438,47.68365],[-122.12586,47.68521],[-122.12676,47.68581],[-122.12897,47.68816],[-122.12947,47.68912],[-122.12974,47.69021],[-122.13012,47.69118],[-122.13012,47.69254],[-122.13035,47.69325],[-122.13069,47.69368],[-122.13194,47.6947],[-122.1322,47.69515],[-122.13222,47.6966],[-122.13191,47.70338],[-122.13175,47.71449],[-122.13208,47.71489],[-122.13322,47.71545],[-122.13357,47.71586],[-122.13472,47.71935],[-122.13566,47.72387],[-122.13586,47.7256],[-122.14009,47.73065],[-122.14025,47.73113],[-122.14051,47.7313],[-122.14124,47.73212],[-122.14199,47.73261],[-122.14194,47.73276],[-122.14227,47.73332],[-122.14211,47.73848],[-122.14227,47.73904],[-122.14276,47.73955],[-122.1458,47.74213],[-122.14871,47.7466],[-122.14909,47.74701],[-122.15227,47.74951],[-122.15253,47.74991],[-122.15265,47.75032],[-122.15271,47.7515],[-122.15387,47.7514],[-122.15562,47.75076],[-122.15618,47.75068],[-122.15882,47.75064],[-122.1592,47.75076],[-122.15974,47.75066],[-122.16109,47.75073],[-122.16147,47.75085],[-122.16249,47.75079],[-122.16333,47.75097],[-122.16466,47.75172],[-122.16514,47.75214],[-122.16533,47.75252],[-122.16531,47.75511],[-122.16543,47.75601],[-122.16526,47.75665],[-122.1644,47.75734],[-122.16424,47.75761],[-122.16388,47.75763],[-122.16323,47.75785],[-122.1621,47.75872],[-122.16067,47.7596],[-122.15947,47.76049],[-122.15844,47.76163],[-122.15768,47.76283],[-122.15729,47.76388],[-122.15606,47.76918],[-122.15533,47.77162],[-122.15398,47.77684],[-122.15368,47.77751],[-122.1532,47.77811],[-122.15235,47.7788],[-122.14541,47.78234],[-122.14406,47.78276],[-122.1416,47.78329],[-122.14075,47.78356],[-122.13969,47.78409],[-122.13889,47.78469],[-122.13837,47.78534],[-122.13803,47.7861],[-122.13708,47.79128],[-122.1368,47.79233],[-122.13653,47.79288],[-122.13606,47.79349],[-122.1347,47.79453],[-122.13379,47.79494],[-122.13284,47.79525],[-122.13207,47.7954],[-122.13027,47.79549],[-122.11983,47.79451],[-122.11833,47.79447],[-122.11659,47.79478],[-122.1157,47.79509],[-122.1144,47.79582],[-122.11358,47.79659],[-122.11314,47.79725],[-122.11017,47.8057],[-122.1094,47.80759],[-122.1089,47.80826],[-122.10818,47.80895],[-122.1073,47.80956],[-122.10619,47.81009],[-122.10334,47.811],[-122.09738,47.81226],[-122.0955,47.81258],[-122.09314,47.81269],[-122.08493,47.81228],[-122.08244,47.8124],[-122.08057,47.81269],[-122.07839,47.81326],[-122.06634,47.81754],[-122.06499,47.81827],[-122.06433,47.81874],[-122.0633,47.81985],[-122.06013,47.82443],[-122.05828,47.82815],[-122.05772,47.82895],[-122.05664,47.82979],[-122.0558,47.83022],[-122.05502,47.83049],[-122.05422,47.83066],[-122.05176,47.83094],[-122.0452,47.83151],[-122.04368,47.83142],[-122.03457,47.82947],[-122.03346,47.82931],[-122.03209,47.82931],[-122.03089,47.82945],[-122.02978,47.82978],[-122.02871,47.83025],[-122.02013,47.83532],[-122.01886,47.83617],[-122.0176,47.83721],[-122.01621,47.83883],[-122.01185,47.84545],[-122.01073,47.84667],[-122.00967,47.8475],[-122.00847,47.84819],[-122.00111,47.8514],[-121.9982,47.85288],[-121.99625,47.85403],[-121.99106,47.85736],[-121.98739,47.85992],[-121.98587,47.86083],[-121.98395,47.86219],[-121.98359,47.86233],[-121.98322,47.8624],[-121.98275,47.86236],[-121.98075,47.86163],[-121.97464,47.86018],[-121.95988,47.85691],[-121.95734,47.85651],[-121.95509,47.85635],[-121.9535,47.85636],[-121.94742,47.85682],[-121.94606,47.85685],[-121.90597,47.85477],[-121.90404,47.85486],[-121.90084,47.85541],[-121.8992,47.85556],[-121.88893,47.85533],[-121.887,47.85514],[-121.86419,47.85124],[-121.86269,47.85103],[-121.8615,47.851],[-121.85971,47.85116],[-121.85111,47.85261],[-121.81767,47.86158],[-121.81646,47.86177],[-121.81017,47.86189],[-121.80812,47.86209],[-121.80351,47.86319],[-121.79744,47.86505],[-121.79563,47.86552],[-121.78014,47.86762],[-121.77812,47.86787],[-121.77758,47.8678],[-121.7771,47.86796],[-121.77531,47.86826],[-121.76533,47.86954],[-121.76267,47.86968],[-121.7603,47.86944],[-121.75178,47.86748],[-121.75015,47.86724],[-121.74889,47.86717],[-121.7349,47.86716],[-121.73343,47.86703],[-121.72967,47.86638],[-121.72258,47.86629],[-121.72154,47.86622],[-121.72051,47.86601],[-121.71945,47.8657],[-121.70747,47.85956],[-121.70126,47.85683],[-121.68882,47.85039],[-121.68508,47.84854],[-121.67856,47.84512],[-121.67649,47.84415],[-121.6718,47.84243],[-121.64902,47.83459],[-121.64656,47.83412],[-121.64422,47.83402],[-121.62344,47.83568],[-121.62226,47.83562],[-121.62064,47.83525],[-121.61997,47.83498],[-121.6194,47.83465],[-121.61853,47.83399],[-121.61779,47.83299],[-121.61734,47.83176],[-121.61736,47.83123],[-121.61754,47.83071],[-121.61919,47.8288],[-121.61953,47.82818],[-121.61965,47.8278],[-121.61966,47.82705],[-121.61941,47.82639],[-121.61871,47.82549],[-121.61162,47.81962],[-121.6067,47.81758],[-121.60438,47.81687],[-121.60181,47.81627],[-121.59893,47.81499],[-121.5976,47.81455],[-121.59697,47.81451],[-121.59598,47.81463],[-121.59497,47.81497],[-121.59387,47.8155],[-121.59313,47.81572],[-121.59156,47.81582],[-121.59045,47.81564],[-121.58954,47.8153],[-121.58528,47.81316],[-121.58413,47.81285],[-121.58052,47.8123],[-121.57977,47.81227],[-121.57922,47.81206],[-121.57846,47.8119],[-121.57791,47.81164],[-121.57708,47.8115],[-121.57599,47.81098],[-121.57469,47.81004],[-121.57429,47.80941],[-121.57409,47.80925],[-121.57391,47.80922]] },
    { day: 13, i: 1, from: "s13-0", to: "s13-1", mode: "drive", min: 105, km: 86.8, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.1236,47.67259],[-122.12237,47.67487],[-122.12162,47.67487],[-122.12166,47.68019],[-122.12198,47.68078],[-122.12438,47.68365],[-122.12586,47.68521],[-122.12676,47.68581],[-122.12897,47.68816],[-122.12947,47.68912],[-122.12974,47.69021],[-122.13012,47.69118],[-122.13012,47.69254],[-122.13035,47.69325],[-122.13069,47.69368],[-122.13194,47.6947],[-122.1322,47.69515],[-122.13222,47.6966],[-122.13191,47.70338],[-122.13175,47.71449],[-122.13208,47.71489],[-122.13322,47.71545],[-122.13357,47.71586],[-122.13472,47.71935],[-122.13566,47.72387],[-122.13586,47.7256],[-122.14009,47.73065],[-122.14025,47.73113],[-122.14051,47.7313],[-122.14124,47.73212],[-122.14199,47.73261],[-122.14194,47.73276],[-122.14227,47.73332],[-122.14211,47.73848],[-122.14227,47.73904],[-122.14276,47.73955],[-122.1458,47.74213],[-122.14871,47.7466],[-122.14909,47.74701],[-122.15227,47.74951],[-122.15253,47.74991],[-122.15265,47.75032],[-122.15271,47.7515],[-122.15387,47.7514],[-122.15562,47.75076],[-122.15618,47.75068],[-122.15882,47.75064],[-122.1592,47.75076],[-122.15974,47.75066],[-122.16109,47.75073],[-122.16147,47.75085],[-122.16249,47.75079],[-122.16324,47.75093],[-122.16466,47.75172],[-122.16514,47.75214],[-122.16529,47.7524],[-122.16539,47.75272],[-122.16531,47.75511],[-122.16543,47.75601],[-122.16526,47.75665],[-122.1644,47.75734],[-122.16424,47.75761],[-122.16388,47.75763],[-122.16323,47.75785],[-122.1621,47.75872],[-122.16067,47.7596],[-122.15947,47.76049],[-122.15844,47.76163],[-122.15768,47.76283],[-122.15729,47.76388],[-122.15606,47.76918],[-122.15533,47.77162],[-122.15398,47.77684],[-122.15341,47.77786],[-122.15269,47.77856],[-122.15175,47.77914],[-122.14793,47.7809],[-122.14728,47.78115],[-122.14688,47.78121],[-122.14558,47.78103],[-122.14378,47.78425],[-122.14338,47.78522],[-122.1432,47.78642],[-122.14333,47.78996],[-122.14335,47.80644],[-122.14328,47.80714],[-122.14302,47.80802],[-122.14071,47.81323],[-122.13559,47.82374],[-122.13507,47.82439],[-122.13449,47.82494],[-122.13112,47.82752],[-122.12968,47.82879],[-122.12878,47.82975],[-122.12762,47.83129],[-122.12551,47.83473],[-122.12282,47.83952],[-122.11681,47.84944],[-122.11661,47.85],[-122.11605,47.85345],[-122.11562,47.85445],[-122.11078,47.85958],[-122.11023,47.86047],[-122.11002,47.86104],[-122.10988,47.86231],[-122.10983,47.87529],[-122.10931,47.89746],[-122.10939,47.89765],[-122.108,47.92783],[-122.10791,47.92831],[-122.10759,47.92903],[-122.10668,47.9301],[-122.10577,47.93073],[-122.10281,47.93214],[-122.10194,47.93275],[-122.10093,47.93368],[-122.10058,47.93515],[-122.1025,47.97331],[-122.10244,47.97382],[-122.10257,47.9743],[-122.1024,47.97457],[-122.10254,47.97482],[-122.10272,47.97681],[-122.10301,47.98283],[-122.10602,48.00091],[-122.10623,48.00254],[-122.10611,48.00288],[-122.10645,48.0036],[-122.10659,48.00435],[-122.10646,48.00468],[-122.10685,48.00579],[-122.10809,48.01305],[-122.10934,48.02146],[-122.10945,48.02245],[-122.10937,48.02264],[-122.11007,48.02764],[-122.11018,48.02789],[-122.09975,48.0287],[-122.09921,48.02869],[-122.09858,48.0288],[-122.09795,48.02869],[-122.09639,48.02896],[-122.08303,48.02998],[-122.08056,48.03009],[-122.08005,48.03005],[-122.07932,48.03015],[-122.07881,48.03003],[-122.0783,48.03014],[-122.07423,48.0303],[-122.05672,48.03233],[-122.05488,48.03279],[-122.05328,48.03351],[-122.04983,48.03599],[-122.04662,48.03878],[-122.04234,48.0428],[-122.0341,48.05015],[-122.03137,48.05317],[-122.03031,48.05415],[-122.01554,48.06728],[-122.01346,48.06905],[-122.01045,48.07114],[-122.00205,48.07856],[-122.00093,48.07934],[-121.99606,48.08169],[-121.99529,48.08194],[-121.99113,48.08296],[-121.99067,48.08313],[-121.99039,48.08314],[-121.99017,48.08306],[-121.98994,48.08314],[-121.98992,48.0833],[-121.99031,48.08357],[-121.99051,48.08388],[-121.99062,48.08431],[-121.99061,48.08578],[-121.9907,48.0862],[-121.9904,48.08656],[-121.99067,48.08735],[-121.99068,48.08774],[-121.99049,48.0886],[-121.99015,48.08912],[-121.9896,48.08965],[-121.98868,48.09017],[-121.98734,48.09055],[-121.98653,48.09063],[-121.98413,48.09066],[-121.98062,48.09133],[-121.98034,48.09128],[-121.98,48.09101],[-121.97917,48.09085],[-121.97877,48.09083],[-121.97799,48.09094],[-121.97714,48.09087],[-121.97442,48.09002],[-121.97335,48.08991],[-121.97282,48.08994],[-121.97189,48.09015],[-121.97137,48.09035],[-121.96911,48.09154],[-121.96839,48.09183],[-121.96577,48.09237],[-121.96318,48.09348],[-121.96237,48.09359],[-121.96158,48.09356],[-121.95923,48.09938],[-121.95871,48.10017],[-121.95787,48.10083],[-121.9572,48.10116],[-121.955,48.10186],[-121.95411,48.10224],[-121.94986,48.10456],[-121.94915,48.10511],[-121.94889,48.10545],[-121.94858,48.10619],[-121.94867,48.10714],[-121.94886,48.10753],[-121.95031,48.10952],[-121.95087,48.11082],[-121.95098,48.11205],[-121.9507,48.11334],[-121.94999,48.11472],[-121.94918,48.11552],[-121.94816,48.11632],[-121.94678,48.11708],[-121.9457,48.11748],[-121.94373,48.11795],[-121.94212,48.1181],[-121.93249,48.11816],[-121.92562,48.11751],[-121.88363,48.11308],[-121.88171,48.11296],[-121.87826,48.11312],[-121.87739,48.11308],[-121.87646,48.11294],[-121.87309,48.11204],[-121.87226,48.11189],[-121.85668,48.11023],[-121.8415,48.1084],[-121.84002,48.10808],[-121.83924,48.10777],[-121.83076,48.10354],[-121.83017,48.1033],[-121.82945,48.10308],[-121.82372,48.10225],[-121.82238,48.10186],[-121.82166,48.10153],[-121.81714,48.09872],[-121.81591,48.09818],[-121.81462,48.09779],[-121.81373,48.09761],[-121.81236,48.09747],[-121.79088,48.09712],[-121.79013,48.09707],[-121.78913,48.0968],[-121.78856,48.09649],[-121.78828,48.09625],[-121.7862,48.09367],[-121.78582,48.09332],[-121.78535,48.09298],[-121.78425,48.0924],[-121.77407,48.08928],[-121.76038,48.08575],[-121.76033,48.08497],[-121.7604,48.08484],[-121.76071,48.08465],[-121.76178,48.08457],[-121.76196,48.08431],[-121.76168,48.08404],[-121.76127,48.08397],[-121.76003,48.0841],[-121.7595,48.08408],[-121.75805,48.08356],[-121.75798,48.08343],[-121.75807,48.08324],[-121.75914,48.08275],[-121.75928,48.08255],[-121.75833,48.08154],[-121.75826,48.08119],[-121.7584,48.0811],[-121.75884,48.08113],[-121.76018,48.08167],[-121.76062,48.08174],[-121.76235,48.0817],[-121.76389,48.0818],[-121.76667,48.0824],[-121.76789,48.08312],[-121.76832,48.08329],[-121.76893,48.08339],[-121.77284,48.08325],[-121.77462,48.0827],[-121.77524,48.08279],[-121.77582,48.08289],[-121.77664,48.08316],[-121.77816,48.08401],[-121.77921,48.08445],[-121.78055,48.0848],[-121.78116,48.08483],[-121.78197,48.0847],[-121.78238,48.08435],[-121.78387,48.08374],[-121.78429,48.08371],[-121.78473,48.08391],[-121.78501,48.08471],[-121.78528,48.08509],[-121.78615,48.08535],[-121.78692,48.08527],[-121.78871,48.08482],[-121.78997,48.08466],[-121.79078,48.08468],[-121.7917,48.08459],[-121.79329,48.08468],[-121.7946,48.08467],[-121.79704,48.08453],[-121.79789,48.08441],[-121.80046,48.08367],[-121.80104,48.08327],[-121.80263,48.08291],[-121.80324,48.0827],[-121.80444,48.08211],[-121.80499,48.08206],[-121.80532,48.08192],[-121.80529,48.08163],[-121.80472,48.08138],[-121.80427,48.08129],[-121.80282,48.08158],[-121.80184,48.08168],[-121.8004,48.08169],[-121.80012,48.08154],[-121.80017,48.08131],[-121.80038,48.0812],[-121.8015,48.08123],[-121.80182,48.08114],[-121.80209,48.08046],[-121.80302,48.08011],[-121.80364,48.07953],[-121.80416,48.07935],[-121.80451,48.07878],[-121.80469,48.07867],[-121.80615,48.07864],[-121.80812,48.07887],[-121.80908,48.07936],[-121.8106,48.0795],[-121.81181,48.07943],[-121.81314,48.07922],[-121.81399,48.07926],[-121.81534,48.0792],[-121.8164,48.07892],[-121.81781,48.0787],[-121.81831,48.07869],[-121.81939,48.07882],[-121.82052,48.07827],[-121.82139,48.07813],[-121.82202,48.07814],[-121.82388,48.07836],[-121.82454,48.07834],[-121.82564,48.07811],[-121.82623,48.07806],[-121.82713,48.07812],[-121.82814,48.07777],[-121.82944,48.0776],[-121.82989,48.07743],[-121.82997,48.07717],[-121.82969,48.07706],[-121.82893,48.07704],[-121.82824,48.07716],[-121.82651,48.0771],[-121.82546,48.07664],[-121.82338,48.07633],[-121.82229,48.07593],[-121.82095,48.07578],[-121.82075,48.0756],[-121.82098,48.07533],[-121.82211,48.07474],[-121.82265,48.0746],[-121.82365,48.07454],[-121.82447,48.07417],[-121.82538,48.0741],[-121.82592,48.07383],[-121.82615,48.07356],[-121.8262,48.07325],[-121.82595,48.07256],[-121.82603,48.07232],[-121.82643,48.07184],[-121.82667,48.07117],[-121.82736,48.06997],[-121.82755,48.06915],[-121.82792,48.06873],[-121.82731,48.06738],[-121.82755,48.06682],[-121.82739,48.0667],[-121.82705,48.06669],[-121.8267,48.06682],[-121.82512,48.06843],[-121.82254,48.06961],[-121.82207,48.06969],[-121.82136,48.0696],[-121.8193,48.06912],[-121.81814,48.06919],[-121.81613,48.06913],[-121.81575,48.06925],[-121.81529,48.06998],[-121.81474,48.07029]] },
    { day: 15, i: 1, from: "s15-0", to: "s15-1", mode: "drive", min: 119, km: 123.8, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.1236,47.67259],[-122.12237,47.67487],[-122.12162,47.67487],[-122.12166,47.68019],[-122.12198,47.68078],[-122.12438,47.68365],[-122.12586,47.68521],[-122.12676,47.68581],[-122.12897,47.68816],[-122.12947,47.68912],[-122.12974,47.69021],[-122.13012,47.69118],[-122.13012,47.69254],[-122.13035,47.69325],[-122.13069,47.69368],[-122.13194,47.6947],[-122.1322,47.69515],[-122.13222,47.6966],[-122.13191,47.70338],[-122.13175,47.71449],[-122.13208,47.71489],[-122.13322,47.71545],[-122.13357,47.71586],[-122.13472,47.71935],[-122.13566,47.72387],[-122.13586,47.7256],[-122.14009,47.73065],[-122.14025,47.73113],[-122.14051,47.7313],[-122.14124,47.73212],[-122.14199,47.73261],[-122.14194,47.73276],[-122.14227,47.73332],[-122.14211,47.73848],[-122.14227,47.73904],[-122.14276,47.73955],[-122.1458,47.74213],[-122.14871,47.7466],[-122.14909,47.74701],[-122.15227,47.74951],[-122.15253,47.74991],[-122.15265,47.75032],[-122.15271,47.7515],[-122.15387,47.7514],[-122.15562,47.75076],[-122.15618,47.75068],[-122.15882,47.75064],[-122.1592,47.75076],[-122.15974,47.75066],[-122.16109,47.75073],[-122.16147,47.75085],[-122.16249,47.75079],[-122.16333,47.75097],[-122.16466,47.75172],[-122.16514,47.75214],[-122.16533,47.75252],[-122.16531,47.75511],[-122.16543,47.75601],[-122.16526,47.75665],[-122.1644,47.75734],[-122.16424,47.75761],[-122.16388,47.75763],[-122.16323,47.75785],[-122.1621,47.75872],[-122.16067,47.7596],[-122.15947,47.76049],[-122.15844,47.76163],[-122.15768,47.76283],[-122.15729,47.76388],[-122.15606,47.76918],[-122.15533,47.77162],[-122.15398,47.77684],[-122.15368,47.77751],[-122.1532,47.77811],[-122.15235,47.7788],[-122.14541,47.78234],[-122.14406,47.78276],[-122.1416,47.78329],[-122.14075,47.78356],[-122.13969,47.78409],[-122.13889,47.78469],[-122.13837,47.78534],[-122.13803,47.7861],[-122.13708,47.79128],[-122.1368,47.79233],[-122.13653,47.79288],[-122.13606,47.79349],[-122.1347,47.79453],[-122.13379,47.79494],[-122.13284,47.79525],[-122.13207,47.7954],[-122.13027,47.79549],[-122.11983,47.79451],[-122.11833,47.79447],[-122.11659,47.79478],[-122.1157,47.79509],[-122.1144,47.79582],[-122.11358,47.79659],[-122.11314,47.79725],[-122.11017,47.8057],[-122.1094,47.80759],[-122.1089,47.80826],[-122.10818,47.80895],[-122.1073,47.80956],[-122.10619,47.81009],[-122.10334,47.811],[-122.09738,47.81226],[-122.0955,47.81258],[-122.09314,47.81269],[-122.08493,47.81228],[-122.08244,47.8124],[-122.08057,47.81269],[-122.07839,47.81326],[-122.06634,47.81754],[-122.06499,47.81827],[-122.06433,47.81874],[-122.0633,47.81985],[-122.06013,47.82443],[-122.05828,47.82815],[-122.05772,47.82895],[-122.05664,47.82979],[-122.0558,47.83022],[-122.05502,47.83049],[-122.05422,47.83066],[-122.05176,47.83094],[-122.0452,47.83151],[-122.04368,47.83142],[-122.03457,47.82947],[-122.03346,47.82931],[-122.03209,47.82931],[-122.03089,47.82945],[-122.02978,47.82978],[-122.02871,47.83025],[-122.02013,47.83532],[-122.01886,47.83617],[-122.0176,47.83721],[-122.01621,47.83883],[-122.01185,47.84545],[-122.01073,47.84667],[-122.00967,47.8475],[-122.00847,47.84819],[-122.00111,47.8514],[-121.9982,47.85288],[-121.99625,47.85403],[-121.99106,47.85736],[-121.98739,47.85992],[-121.98587,47.86083],[-121.98395,47.86219],[-121.98344,47.86237],[-121.9826,47.86232],[-121.98075,47.86163],[-121.97296,47.8598],[-121.95988,47.85691],[-121.95734,47.85651],[-121.95509,47.85635],[-121.9535,47.85636],[-121.94742,47.85682],[-121.94606,47.85685],[-121.90597,47.85477],[-121.90404,47.85486],[-121.90084,47.85541],[-121.8992,47.85556],[-121.88893,47.85533],[-121.887,47.85514],[-121.86419,47.85124],[-121.86269,47.85103],[-121.8615,47.851],[-121.85971,47.85116],[-121.85111,47.85261],[-121.81767,47.86158],[-121.81646,47.86177],[-121.81017,47.86189],[-121.80812,47.86209],[-121.80351,47.86319],[-121.79744,47.86505],[-121.79563,47.86552],[-121.78014,47.86762],[-121.77812,47.86787],[-121.77758,47.8678],[-121.7771,47.86796],[-121.77531,47.86826],[-121.76533,47.86954],[-121.76267,47.86968],[-121.7603,47.86944],[-121.75178,47.86748],[-121.75015,47.86724],[-121.74889,47.86717],[-121.7349,47.86716],[-121.73343,47.86703],[-121.72967,47.86638],[-121.72258,47.86629],[-121.72154,47.86622],[-121.72051,47.86601],[-121.71945,47.8657],[-121.71827,47.86514],[-121.70747,47.85956],[-121.70126,47.85683],[-121.68882,47.85039],[-121.68508,47.84854],[-121.67856,47.84512],[-121.67649,47.84415],[-121.6718,47.84243],[-121.64902,47.83459],[-121.64829,47.8344],[-121.64635,47.83409],[-121.64481,47.83401],[-121.64332,47.83405],[-121.62344,47.83568],[-121.62226,47.83562],[-121.62141,47.83547],[-121.61997,47.83498],[-121.61891,47.83432],[-121.61816,47.83357],[-121.61779,47.83299],[-121.61734,47.83176],[-121.61736,47.83123],[-121.61754,47.83071],[-121.61919,47.8288],[-121.61965,47.8278],[-121.61966,47.82705],[-121.61956,47.82668],[-121.6192,47.82605],[-121.61871,47.82549],[-121.61162,47.81962],[-121.6067,47.81758],[-121.60438,47.81687],[-121.60181,47.81627],[-121.59893,47.81499],[-121.59785,47.8146],[-121.59729,47.81452],[-121.59648,47.81454],[-121.59549,47.81477],[-121.59387,47.8155],[-121.59313,47.81572],[-121.59197,47.81583],[-121.5912,47.8158],[-121.59045,47.81564],[-121.58954,47.8153],[-121.58528,47.81316],[-121.58413,47.81285],[-121.58026,47.81227],[-121.57955,47.81229],[-121.57882,47.81245],[-121.57566,47.81358],[-121.57492,47.81375],[-121.5735,47.81384],[-121.57167,47.81362],[-121.57067,47.81338],[-121.56987,47.8129],[-121.56951,47.81254],[-121.56868,47.81137],[-121.56781,47.81075],[-121.56705,47.81048],[-121.56452,47.80993],[-121.5639,47.80971],[-121.56221,47.80887],[-121.56136,47.80856],[-121.5578,47.80761],[-121.55709,47.80751],[-121.55396,47.80755],[-121.55218,47.8072],[-121.55134,47.80711],[-121.54979,47.8072],[-121.54816,47.80773],[-121.54757,47.80809],[-121.54554,47.80964],[-121.54449,47.81007],[-121.54306,47.81024],[-121.54035,47.81015],[-121.53934,47.80998],[-121.53816,47.8096],[-121.53116,47.80635],[-121.52792,47.80461],[-121.52696,47.80422],[-121.52595,47.80403],[-121.52502,47.80403],[-121.52409,47.80418],[-121.52267,47.80455],[-121.52165,47.80464],[-121.51904,47.80457],[-121.51771,47.80419],[-121.51673,47.80355],[-121.51624,47.80289],[-121.51538,47.79906],[-121.51333,47.79498],[-121.51281,47.79342],[-121.51249,47.79289],[-121.51211,47.79259],[-121.50618,47.78924],[-121.50199,47.7869],[-121.49965,47.78573],[-121.49873,47.7851],[-121.49821,47.78461],[-121.4977,47.78385],[-121.49639,47.78132],[-121.49563,47.78038],[-121.4679,47.75854],[-121.46181,47.75384],[-121.46035,47.75321],[-121.45941,47.75292],[-121.45697,47.75241],[-121.45567,47.75197],[-121.45406,47.75097],[-121.45271,47.74983],[-121.44838,47.74656],[-121.44781,47.74622],[-121.44707,47.74594],[-121.44388,47.74524],[-121.44229,47.74467],[-121.44084,47.7438],[-121.43897,47.74183],[-121.43806,47.74126],[-121.42145,47.73411],[-121.41956,47.73336],[-121.41413,47.73144],[-121.41267,47.73115],[-121.40874,47.73085],[-121.40753,47.7306],[-121.40642,47.73017],[-121.40471,47.72914],[-121.40394,47.72879],[-121.39853,47.72742],[-121.39745,47.727],[-121.39571,47.72591],[-121.39413,47.72427],[-121.39175,47.72154],[-121.39045,47.72056],[-121.38922,47.71991],[-121.38352,47.71808],[-121.38051,47.71692],[-121.37922,47.71621],[-121.37814,47.7153],[-121.37632,47.71355],[-121.37489,47.71255],[-121.3739,47.712],[-121.37147,47.71098],[-121.36999,47.71051],[-121.36866,47.71024],[-121.36733,47.71021],[-121.36592,47.71036],[-121.35926,47.71193],[-121.35841,47.71196],[-121.35489,47.71184],[-121.35395,47.7119],[-121.3526,47.71218],[-121.34847,47.71377],[-121.34725,47.71415],[-121.34604,47.71443],[-121.34536,47.7145],[-121.34433,47.71447],[-121.32637,47.712],[-121.3248,47.71197],[-121.31619,47.71229],[-121.31439,47.71216],[-121.30629,47.71131],[-121.30453,47.71124],[-121.30332,47.71132],[-121.29224,47.71248],[-121.29023,47.71281],[-121.28855,47.71328],[-121.28748,47.71368],[-121.28222,47.71652],[-121.28063,47.71699],[-121.27939,47.71719],[-121.27785,47.71724],[-121.27656,47.71716],[-121.27545,47.71698],[-121.27398,47.71651],[-121.27193,47.71543],[-121.27094,47.71502],[-121.26974,47.71472],[-121.26816,47.71466],[-121.25266,47.71601],[-121.24297,47.71675],[-121.24166,47.71696],[-121.23888,47.7178],[-121.23765,47.71804],[-121.23654,47.71812],[-121.23299,47.71816],[-121.2308,47.71812],[-121.2265,47.71765],[-121.22268,47.71752],[-121.21477,47.71706],[-121.21348,47.71687],[-121.21051,47.71622],[-121.20938,47.71612],[-121.20644,47.71608],[-121.20142,47.7151],[-121.19926,47.71487],[-121.19704,47.71492],[-121.18958,47.71537],[-121.18682,47.71576],[-121.18557,47.71583],[-121.17732,47.71521],[-121.176,47.71495],[-121.16219,47.71099],[-121.16087,47.71079],[-121.15965,47.71076],[-121.15844,47.71087],[-121.15522,47.71145],[-121.13996,47.71437],[-121.13811,47.71484],[-121.1331,47.71647],[-121.13217,47.71669],[-121.1308,47.71679],[-121.12506,47.7166],[-121.12435,47.71664],[-121.12382,47.71676],[-121.12332,47.71697],[-121.12279,47.7174],[-121.1225,47.71786],[-121.12241,47.71836],[-121.12249,47.71868],[-121.12288,47.71923],[-121.12336,47.71958],[-121.12384,47.71977],[-121.12494,47.71994],[-121.12924,47.71988],[-121.13208,47.72028],[-121.13514,47.72043],[-121.13556,47.72052],[-121.13634,47.72084],[-121.1369,47.72122],[-121.1377,47.72241],[-121.13794,47.72336],[-121.13786,47.72504],[-121.13663,47.72932],[-121.13618,47.73006],[-121.13499,47.73161],[-121.13408,47.73253],[-121.13187,47.73448],[-121.12906,47.73678],[-121.12711,47.73867],[-121.12665,47.73921],[-121.12483,47.74194],[-121.12139,47.74605],[-121.12079,47.7464],[-121.11998,47.74672],[-121.11885,47.74703],[-121.11814,47.74712],[-121.1088,47.74753],[-121.10582,47.74754],[-121.1047,47.74763],[-121.10263,47.74795],[-121.10101,47.74801],[-121.09902,47.7478],[-121.09744,47.7474],[-121.09605,47.74683],[-121.0935,47.74549],[-121.09247,47.74511],[-121.0917,47.74501],[-121.09111,47.74501],[-121.09046,47.7451],[-121.08973,47.74533],[-121.08917,47.74564],[-121.08809,47.7466],[-121.08736,47.74706],[-121.08465,47.74813],[-121.08021,47.75105],[-121.07948,47.75167],[-121.07882,47.75242],[-121.07664,47.75509],[-121.07615,47.75583],[-121.07564,47.75703],[-121.07529,47.7587],[-121.07528,47.75975],[-121.07543,47.76046],[-121.07687,47.7634],[-121.07739,47.76485],[-121.07774,47.76694],[-121.07771,47.76854],[-121.07746,47.76929],[-121.0767,47.77036],[-121.07526,47.77165],[-121.07393,47.7727],[-121.07252,47.77365],[-121.06931,47.77556],[-121.06624,47.77775],[-121.06343,47.77931],[-121.06202,47.77992],[-121.06069,47.78036],[-121.05581,47.78149],[-121.05429,47.78168],[-121.05347,47.78168],[-121.05264,47.78158],[-121.05044,47.78108],[-121.04921,47.78089],[-121.04754,47.78094],[-121.04252,47.78173],[-121.04132,47.78215],[-121.0393,47.78303],[-121.04022,47.78363],[-121.04061,47.78422],[-121.04237,47.78481],[-121.04436,47.78533],[-121.04591,47.78582],[-121.04716,47.78645],[-121.04815,47.7865],[-121.04936,47.78676],[-121.04983,47.78673],[-121.05044,47.7868],[-121.05218,47.78738],[-121.05272,47.78779],[-121.05362,47.78798],[-121.05425,47.78823],[-121.05526,47.78913],[-121.05542,47.78957],[-121.05552,47.79042],[-121.05576,47.79075],[-121.05824,47.7923],[-121.0594,47.79344],[-121.06069,47.79438],[-121.06105,47.79453],[-121.06172,47.79465],[-121.06223,47.79497],[-121.06247,47.79519],[-121.06268,47.79562],[-121.06332,47.79604],[-121.06413,47.79682],[-121.06454,47.79808],[-121.06524,47.79906],[-121.0652,47.79927],[-121.06494,47.79938],[-121.06462,47.79932],[-121.06319,47.798],[-121.06291,47.79802],[-121.06283,47.79822],[-121.06406,47.7999],[-121.06453,47.80031],[-121.06501,47.80059],[-121.06965,47.80269],[-121.07062,47.80289],[-121.07201,47.80291],[-121.07384,47.80261],[-121.0765,47.80253],[-121.07673,47.80239],[-121.07713,47.8023],[-121.07723,47.80234]] },
    { day: 17, i: 1, from: "s17-0", to: "s17-1", mode: "drive", min: 73, km: 72.1, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.12715,47.67097],[-122.12938,47.66945],[-122.12968,47.66911],[-122.12979,47.66881],[-122.12975,47.66849],[-122.12908,47.66752],[-122.12926,47.66708],[-122.13126,47.66607],[-122.1321,47.66553],[-122.13329,47.66434],[-122.13404,47.66329],[-122.13743,47.65676],[-122.13801,47.65461],[-122.13807,47.65399],[-122.13802,47.6526],[-122.13773,47.65151],[-122.13491,47.64544],[-122.13468,47.64468],[-122.13449,47.64322],[-122.13463,47.64208],[-122.1349,47.64122],[-122.13529,47.6402],[-122.13615,47.63904],[-122.13708,47.63815],[-122.13828,47.63741],[-122.13981,47.63672],[-122.14291,47.63667],[-122.14302,47.63666],[-122.1431,47.63637],[-122.14329,47.62017],[-122.14303,47.61164],[-122.14309,47.60366],[-122.1426,47.60113],[-122.14276,47.596],[-122.14286,47.58264],[-122.14271,47.58205],[-122.1424,47.58159],[-122.14141,47.58083],[-122.14039,47.57958],[-122.14022,47.57901],[-122.14029,47.5783],[-122.14015,47.57723],[-122.13867,47.57722],[-122.13851,47.57727],[-122.13783,47.57797],[-122.13726,47.57825],[-122.1368,47.57831],[-122.13526,47.57829],[-122.13373,47.57814],[-122.13291,47.57798],[-122.13013,47.57725],[-122.1291,47.57689],[-122.1059,47.5686],[-122.10418,47.56776],[-122.08756,47.55855],[-122.07028,47.55186],[-122.05568,47.54626],[-122.05471,47.54594],[-122.05303,47.54554],[-122.0523,47.54544],[-122.04674,47.54489],[-122.0456,47.54465],[-122.044,47.54416],[-122.03792,47.54129],[-122.03688,47.54073],[-122.03577,47.54],[-122.03484,47.53928],[-122.03395,47.53841],[-122.02942,47.53335],[-122.02819,47.53251],[-122.02774,47.5323],[-122.02618,47.53181],[-122.02495,47.53161],[-122.02371,47.53155],[-122.02234,47.53167],[-122.02126,47.5319],[-122.02042,47.53217],[-122.01948,47.53258],[-122.01394,47.53559],[-122.01291,47.53595],[-122.01123,47.53636],[-122.01024,47.53649],[-122.00929,47.53652],[-122.00748,47.53638],[-122.00592,47.536],[-122.00047,47.53359],[-121.99715,47.53249],[-121.99356,47.53165],[-121.99219,47.53142],[-121.98952,47.53112],[-121.98267,47.53078],[-121.9815,47.53085],[-121.98023,47.53107],[-121.97885,47.5315],[-121.97779,47.532],[-121.97671,47.53275],[-121.9749,47.53434],[-121.9739,47.53496],[-121.97309,47.5353],[-121.9722,47.53557],[-121.97034,47.53581],[-121.96924,47.53577],[-121.96778,47.53553],[-121.9618,47.53359],[-121.9594,47.53303],[-121.94719,47.53181],[-121.94563,47.53158],[-121.94378,47.53098],[-121.94251,47.53029],[-121.94179,47.52973],[-121.94097,47.52885],[-121.937,47.52361],[-121.9363,47.52289],[-121.93518,47.5221],[-121.93385,47.52149],[-121.93047,47.52053],[-121.92914,47.52005],[-121.92098,47.51658],[-121.91133,47.51152],[-121.90983,47.51055],[-121.90704,47.50832],[-121.90566,47.50741],[-121.90467,47.50694],[-121.90319,47.50642],[-121.90206,47.50615],[-121.90085,47.50597],[-121.89887,47.5059],[-121.89719,47.50604],[-121.86737,47.51102],[-121.86478,47.51118],[-121.85815,47.51097],[-121.85601,47.51112],[-121.8551,47.51131],[-121.84433,47.51421],[-121.84295,47.51449],[-121.84113,47.51463],[-121.83971,47.51459],[-121.83829,47.5144],[-121.83685,47.51406],[-121.83564,47.51364],[-121.83478,47.51324],[-121.83308,47.51213],[-121.82151,47.50187],[-121.81383,47.4955],[-121.81288,47.49495],[-121.81156,47.49436],[-121.80151,47.49105],[-121.79959,47.49019],[-121.79773,47.48906],[-121.79596,47.48755],[-121.78437,47.47599],[-121.78355,47.47532],[-121.78273,47.47479],[-121.78111,47.47403],[-121.78013,47.47372],[-121.77888,47.47343],[-121.77766,47.47325],[-121.77664,47.47319],[-121.74489,47.47327],[-121.74294,47.47322],[-121.74126,47.47303],[-121.73948,47.4726],[-121.73064,47.46995],[-121.7189,47.4656],[-121.71648,47.46477],[-121.71291,47.4639],[-121.70947,47.46321],[-121.70856,47.46294],[-121.70708,47.46236],[-121.70573,47.46156],[-121.70499,47.46098],[-121.70382,47.45971],[-121.70319,47.45862],[-121.70296,47.45794],[-121.70249,47.45529],[-121.70216,47.45424],[-121.70068,47.45088],[-121.70008,47.44987],[-121.69928,47.44886],[-121.69762,47.44739],[-121.69611,47.44643],[-121.6945,47.44567],[-121.69207,47.44472],[-121.69041,47.44398],[-121.68905,47.4436],[-121.68742,47.44332],[-121.68571,47.44331],[-121.68068,47.44383],[-121.67928,47.44383],[-121.67771,47.44368],[-121.67336,47.44299],[-121.67183,47.44286],[-121.6706,47.44287],[-121.66599,47.44312],[-121.6648,47.44312],[-121.6627,47.44294],[-121.66112,47.44269],[-121.65942,47.44228],[-121.65708,47.44145],[-121.64275,47.4346],[-121.64119,47.43373],[-121.63737,47.43136],[-121.635,47.43027],[-121.63435,47.43006],[-121.63282,47.42962],[-121.63162,47.42941],[-121.62264,47.42843],[-121.62086,47.42842],[-121.6175,47.42882],[-121.6158,47.42894],[-121.61485,47.42892],[-121.61402,47.4288],[-121.61314,47.42863],[-121.60407,47.42558],[-121.60307,47.42534],[-121.5988,47.42482],[-121.59788,47.42458],[-121.59612,47.42386],[-121.59493,47.42302],[-121.59195,47.42051],[-121.5878,47.41808],[-121.58712,47.41747],[-121.58648,47.41671],[-121.58475,47.41399],[-121.58424,47.41339],[-121.5834,47.41274],[-121.58052,47.41127],[-121.57582,47.40909],[-121.57427,47.40792],[-121.57314,47.4069],[-121.57164,47.40585],[-121.57022,47.40528],[-121.56932,47.40503],[-121.56102,47.40351],[-121.56012,47.40324],[-121.55814,47.40246],[-121.55178,47.39886],[-121.55056,47.39831],[-121.54983,47.39807],[-121.54831,47.39774],[-121.54279,47.39726],[-121.53253,47.39581],[-121.52646,47.39458],[-121.52636,47.39589],[-121.52647,47.3962],[-121.52669,47.39633],[-121.52698,47.39636],[-121.5284,47.39615],[-121.52925,47.39613],[-121.53346,47.39674],[-121.53542,47.39752],[-121.53663,47.39845],[-121.54059,47.39898],[-121.54174,47.39922],[-121.54183,47.39935],[-121.54177,47.39948],[-121.54155,47.39951],[-121.54083,47.39935],[-121.53933,47.39927],[-121.53837,47.39928],[-121.53641,47.39916],[-121.5356,47.39919],[-121.53379,47.39883],[-121.53262,47.39878],[-121.53152,47.39859],[-121.52983,47.39856],[-121.5292,47.39872],[-121.52853,47.39902],[-121.52756,47.39913],[-121.52738,47.3992],[-121.52735,47.39931],[-121.52762,47.39939],[-121.52882,47.3992],[-121.5301,47.39911],[-121.53123,47.39943],[-121.53252,47.39965],[-121.53262,47.39985],[-121.53249,47.39994],[-121.53185,47.39988],[-121.531,47.39995],[-121.53018,47.40015],[-121.52929,47.40059],[-121.52894,47.40059],[-121.52836,47.40044],[-121.52811,47.40052],[-121.52818,47.4007],[-121.52928,47.40124],[-121.52985,47.40119],[-121.5305,47.40097],[-121.53075,47.40107],[-121.53075,47.40124],[-121.53025,47.40144],[-121.52979,47.40177],[-121.52837,47.40202],[-121.52781,47.40224],[-121.52691,47.40209],[-121.52612,47.40213],[-121.52546,47.40201],[-121.52509,47.40182],[-121.5247,47.40136],[-121.5241,47.40106],[-121.52401,47.40063],[-121.52381,47.40052],[-121.52356,47.40068],[-121.52345,47.40104],[-121.52371,47.40145],[-121.52362,47.40185],[-121.52318,47.40264],[-121.52291,47.40277],[-121.52266,47.40267],[-121.52283,47.40209],[-121.52258,47.40155],[-121.52221,47.40139],[-121.52125,47.40117],[-121.52056,47.40072],[-121.52012,47.40066],[-121.5193,47.40073],[-121.51846,47.40114]] },
    { day: 18, i: 1, from: "s18-0", to: "s18-1", mode: "drive", min: 34, km: 38.2, line: [[-122.12404,47.66937],[-122.12416,47.6697],[-122.12419,47.67085],[-122.12468,47.67196],[-122.12715,47.67097],[-122.12938,47.66945],[-122.12968,47.66911],[-122.12979,47.66868],[-122.12969,47.66837],[-122.12912,47.66764],[-122.12918,47.6672],[-122.12938,47.66699],[-122.13126,47.66607],[-122.1321,47.66553],[-122.13329,47.66434],[-122.13404,47.66329],[-122.13743,47.65676],[-122.13801,47.65461],[-122.13809,47.65343],[-122.13802,47.6526],[-122.13773,47.65151],[-122.13734,47.65055],[-122.13491,47.64544],[-122.13457,47.6442],[-122.13449,47.64322],[-122.13463,47.64208],[-122.13529,47.6402],[-122.13615,47.63904],[-122.13665,47.63853],[-122.13817,47.63736],[-122.14875,47.63129],[-122.15043,47.63054],[-122.15197,47.63007],[-122.15332,47.6298],[-122.15567,47.62955],[-122.15713,47.62958],[-122.16401,47.63023],[-122.16499,47.63022],[-122.16868,47.62995],[-122.1698,47.62997],[-122.17124,47.63014],[-122.17831,47.63177],[-122.18039,47.63211],[-122.18189,47.63216],[-122.18564,47.63203],[-122.18694,47.63212],[-122.18837,47.63251],[-122.18935,47.6332],[-122.18946,47.63346],[-122.18939,47.63363],[-122.18914,47.63379],[-122.18856,47.63381],[-122.18817,47.63355],[-122.18806,47.63322],[-122.18857,47.63003],[-122.18887,47.6267],[-122.18895,47.61523],[-122.18883,47.61159],[-122.18847,47.60938],[-122.18785,47.60771],[-122.1874,47.60696],[-122.18636,47.60556],[-122.18281,47.60151],[-122.18206,47.60032],[-122.18173,47.59902],[-122.18137,47.59207],[-122.18117,47.59106],[-122.18001,47.58823],[-122.17898,47.58626],[-122.17669,47.58365],[-122.17584,47.58231],[-122.17525,47.58107],[-122.17491,47.58008],[-122.17472,47.57923],[-122.17467,47.57791],[-122.17486,47.57658],[-122.1754,47.57539],[-122.17676,47.57317],[-122.17857,47.56979],[-122.1797,47.56847],[-122.18077,47.56757],[-122.18184,47.56696],[-122.18399,47.56617],[-122.18528,47.56556],[-122.18589,47.56513],[-122.18657,47.56448],[-122.18702,47.56372],[-122.18757,47.5616],[-122.18873,47.55917],[-122.19252,47.55384],[-122.1938,47.55249],[-122.19462,47.55132],[-122.19516,47.55029],[-122.19553,47.54918],[-122.19578,47.54749],[-122.19575,47.54328],[-122.19565,47.54207],[-122.19484,47.53874],[-122.19478,47.5378],[-122.19512,47.53684],[-122.19657,47.53471],[-122.19715,47.53368],[-122.19766,47.53232],[-122.19799,47.53069],[-122.19806,47.52715],[-122.19871,47.51829],[-122.19813,47.509],[-122.19766,47.5054],[-122.19737,47.50421],[-122.19663,47.50205],[-122.19556,47.49942],[-122.19461,47.49748],[-122.19199,47.49331],[-122.19177,47.49265],[-122.19174,47.49178],[-122.19201,47.49092],[-122.19302,47.48948],[-122.19378,47.48739],[-122.19444,47.48639],[-122.19932,47.48131],[-122.20238,47.47919],[-122.20298,47.47861],[-122.20334,47.4781],[-122.20372,47.47708],[-122.204,47.473],[-122.20423,47.47226],[-122.2046,47.4716],[-122.20574,47.47035],[-122.20655,47.4698],[-122.20805,47.4691],[-122.20946,47.46875],[-122.21504,47.46811],[-122.22414,47.4676],[-122.23123,47.46735],[-122.2335,47.4672],[-122.23487,47.46702],[-122.23703,47.46655],[-122.24996,47.46255],[-122.25147,47.46214],[-122.2527,47.46195],[-122.25389,47.46192],[-122.25555,47.46209],[-122.26053,47.46342],[-122.26159,47.46353],[-122.26239,47.46352],[-122.26329,47.4634],[-122.26551,47.46278],[-122.26642,47.46263],[-122.2675,47.4626],[-122.26832,47.46269],[-122.26972,47.46313],[-122.27391,47.46535],[-122.27482,47.46565],[-122.27622,47.46586],[-122.27783,47.46577],[-122.27902,47.46547],[-122.2801,47.46497],[-122.28247,47.46352],[-122.28349,47.46318],[-122.28482,47.46306],[-122.28584,47.4631],[-122.28916,47.46368],[-122.29197,47.46398],[-122.29274,47.46393],[-122.29339,47.46377],[-122.29431,47.46327],[-122.29949,47.45848],[-122.30014,47.45772],[-122.30051,47.4569],[-122.30068,47.45513],[-122.3006,47.45256],[-122.3004,47.45184],[-122.29981,47.45087],[-122.30008,47.45067],[-122.30133,47.45063],[-122.30108,47.45011],[-122.30073,47.44968],[-122.29838,47.44799],[-122.29793,47.44758],[-122.29774,47.44721],[-122.29773,47.44679],[-122.29785,47.44646],[-122.29824,47.44609],[-122.3007,47.44468],[-122.30184,47.44391],[-122.30196,47.44363],[-122.30188,47.44335],[-122.30099,47.4427]] }
  ],
  packing: {
    cats: [
      {
        id: "se-0",
        name: { en: "Must Bring" },
        icon: "pin",
        items: [
          { id: "se-0-0", text: { en: "Passport" } },
          { id: "se-0-1", text: { en: "VISA registration (Umechan)" } },
          { id: "se-0-2", text: { en: "Driver's license (Waylon)" } },
          { id: "se-0-3", text: { en: "Phone" } },
          { id: "se-0-4", text: { en: "Phone charger" } },
          { id: "se-0-5", text: { en: "Clothes" }, note: { en: "A few days' worth — wash every few days" } },
          { id: "se-0-6", text: { en: "Camera" } },
          { id: "se-0-7", text: { en: "Tripod" } },
          { id: "se-0-8", text: { en: "Mt Rainier empty coffee cup" } }
        ]
      },
      {
        id: "se-1",
        name: { en: "SUP & Swim" },
        icon: "waves",
        items: [{ id: "se-1-0", text: { en: "Swimsuit" } }, { id: "se-1-1", text: { en: "Waterproof phone case" } }]
      },
      {
        id: "se-2",
        name: { en: "Hiking" },
        icon: "footprints",
        items: [
          { id: "se-2-0", text: { en: "Hiking shoes" } },
          { id: "se-2-1", text: { en: "Gas burner" } },
          { id: "se-2-2", text: { en: "Hat" } },
          { id: "se-2-3", text: { en: "Sunscreen" } },
          { id: "se-2-4", text: { en: "Water filter" }, note: { en: "For the Enchantments" } },
          { id: "se-2-5", text: { en: "Northwest Forest Pass" }, note: { en: "Day pass — wta.org/go-outside/passes" } }
        ]
      },
      {
        id: "se-3",
        name: { en: "Souvenirs" },
        icon: "gift",
        items: [
          { id: "se-3-0", text: { en: "Postcards" } },
          { id: "se-3-1", text: { en: "Souvenir requests" }, note: { en: "Ian · Brittany · Sonia (check requests)" } }
        ]
      }
    ]
  }
};
