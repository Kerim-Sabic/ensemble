// The forty searches of G22, written with their right answers before any ranking was. `build` was used while it was made;
// `final` is run once, at the end. A key names something planted in world.ts. Today is Tuesday, 15 December 2026, 10:00.
export interface Search { q: string; want: string }

export const build: Search[] = [
  { q: 'the blue flyer from October', want: 'made:flyer-blue' },
  { q: 'pricing page', want: 'made:pricing' },
  { q: 'what did we say about the parking permit', want: 'said:permit' },
  { q: 'dark mode', want: 'set:Appearance' },
  { q: 'chat with the plumber offer', want: 'chat:plumber' },
  { q: 'tabelle umsatz september', want: 'made:revenue-sep' },
  { q: 'invocie template', want: 'made:invoice' },
  { q: 'lease heating costs', want: 'doc:lease-heating' },
  { q: 'new chat', want: 'cmd:new-chat' },
  { q: 'video of the bakery yesterday', want: 'made:bakery-film' },
  { q: 'wifi password for guests', want: 'note:guest-wifi' },
  { q: 'checkout.ts', want: 'file:src/shop/checkout.ts' },
  { q: 'Logo Entwurf letzte Woche', want: 'made:logo-draft' },
  { q: 'allergy list summer camp', want: 'said:allergy' },
  { q: 'stop the sounds', want: 'set:Notice sounds' },
  { q: 'zahnarzt termin', want: 'said:dentist' },
  { q: 'menu for the wedding', want: 'made:wedding-menu' },
  { q: 'trip to lisbon', want: 'chat:lisbon' },
  { q: 'keyboard shortcuts', want: 'cmd:shortcuts' },
  { q: 'recipe sourdough hydration', want: 'note:sourdough' },
]

export const final: Search[] = [
  { q: 'green poster from august', want: 'made:poster-green' },
  { q: 'landing page for the yoga studio', want: 'made:yoga' },
  { q: 'where did I write about the broken dishwasher', want: 'said:dishwasher' },
  { q: 'mitgliederliste excel', want: 'made:members' },
  { q: 'chat about the tax return', want: 'chat:tax' },
  { q: 'photo of the red bicycle', want: 'made:bicycle' },
  { q: 'notice period', want: 'doc:lease-notice' },
  { q: 'start with windows', want: 'set:Open when I sign in to Windows' },
  { q: 'newletter november', want: 'made:newsletter-nov' },
  { q: 'presentation for investors last month', want: 'made:investor-deck' },
  { q: 'gate code', want: 'said:gate' },
  { q: 'rechnung maler', want: 'said:painter' },
  { q: 'who picks up the keys on friday', want: 'said:keys' },
  { q: 'tomato', want: 'note:tomatoes' },
  { q: 'inventory.py', want: 'file:tools/inventory.py' },
  { q: 'add an account', want: 'cmd:account' },
  { q: 'marathon training plan', want: 'made:marathon' },
  { q: 'geburtstag oma einladung', want: 'made:grandma-card' },
  { q: 'podcast intro music', want: 'made:podcast-jingle' },
  { q: 'moving boxes', want: 'chat:move' },
]

// Twenty more (27 December 2026), written before anything was changed for them: words made of words, one language asking
// for what stands there in the other, and a message against a chat whose name has a part of it. In the world with `more`.
export const joined: Search[] = [
  { q: 'kellerschlüssel', want: 'said:cellar-key' },
  { q: 'heizungsrechnung', want: 'made:heating-bill' },
  { q: 'geburtstagskuchen', want: 'note:birthday-cake' },
  { q: 'hundeversicherung', want: 'said:dog-insurance' },
  { q: 'gartenzaun streichen', want: 'said:fence' },
  { q: 'apfelkuchen rezept', want: 'note:apple-cake' },
  { q: 'wohnzimmerlampe', want: 'said:lamp' },
  { q: 'stromzähler', want: 'said:power-meter' },
  { q: 'mietvertrag garage', want: 'doc:garage' },
  { q: 'zugfahrkarte', want: 'said:train-ticket' },
  { q: 'bookshelf', want: 'said:bookshelf' },
  { q: 'parking ticket', want: 'said:parking-ticket' },
  { q: 'passport photo', want: 'said:passport-photo' },
  { q: 'raincoat', want: 'said:raincoat' },
  { q: 'fire alarm', want: 'said:fire-alarm' },
  { q: 'water meter reading', want: 'said:water-meter' },
  { q: 'screenprint shirts', want: 'made:shirts' },
  { q: 'swimming pool rules', want: 'made:pool-rules' },
  { q: 'cottage deposit', want: 'doc:cottage' },
  { q: 'babysitter phone number', want: 'said:babysitter' },
]

// Ten more of the same sort, written after the twenty were repaired and run once.
export const once: Search[] = [
  { q: 'dachfenster', want: 'said:roof-window' },
  { q: 'winterreifen', want: 'said:winter-tyres' },
  { q: 'kindermalbuch', want: 'made:colouring' },
  { q: 'kartoffelsuppe', want: 'note:potato-soup' },
  { q: 'rückenschmerzen', want: 'said:back-pain' },
  { q: 'door lock', want: 'said:door-lock' },
  { q: 'türschloss', want: 'said:door-lock' },
  { q: 'snow tyres winter', want: 'said:winter-tyres' },
  { q: 'potato soup', want: 'note:potato-soup' },
  { q: 'roof window leaking', want: 'said:roof-window' },
]
