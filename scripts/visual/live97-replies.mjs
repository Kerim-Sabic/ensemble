// What the replies in live97.mjs say: ordinary Markdown as any model writes it, and Live answer blocks. All of it is invented.
const ui = (o) => '```ui\n' + JSON.stringify(o) + '\n```'
export const table = (head, rows) => `| ${head.join(' | ')} |\n|${head.map(() => ' --- |').join('')}\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`

export const PLACES = table(['', 'Ljubljana', 'Valencia', 'Lisbon'], [
  ['Cost per person', '€383', '€439', '€526'],
  ['Longest journey', '5 h', '9 h', '6 h'],
  ['Rainy days in May', '13', '5', '7'],
  ['Room for all twelve', 'Yes', 'Yes', 'No'],
  ['Workspace', 'A small one in the hotel', 'One big room next door', 'Closes at 18:00'],
])

export const ASKED = {
  places: 'We are twelve people. Where should we go for the offsite in May?',
  laptops: 'Which laptop should I get for travel?',
  questions: 'Can you ask the hotel for a group price?',
  compare: 'Where should the twelve of us go for the offsite in May?',
  van: 'What would the van cost us a month?',
  print: 'What if we change the print run?',
  form: 'What do you need to get a quote?',
  sky: 'Why is the sky blue?',
}

export const REPLIES = {
  places: `Three places fit your dates, and each is good at something different.\n\n${PLACES}\n\nPrices are from 14 December, for three nights with travel. Valencia is the only one where four of you would have to change planes.`,
  laptops: `For travel I would look at these four.\n\n${table(['Laptop', 'Price', 'Battery', 'Weight', 'Screen'], [
    ['Aster 13', '$1,099', '18 h', '1.24 kg', '13.6"'],
    ['Birch X1', '$1,429', '14 h', '1.12 kg', '14"'],
    ['Cedar Go', '$799', '11 h', '1.38 kg', '13"'],
    ['Delta Pro 14', '$1,999', '21 h', '1.61 kg', '14.2"'],
  ])}\n\nThe Aster is the safe choice. The Birch is lighter, and you pay for that with four hours of battery.`,
  questions: `I can ask today. I need a few things from you first:

1. **Dates**: which nights in May work for everyone?
2. **Rooms**: should everyone have their own room, or are shared twins fine?
3. **Budget**: what is the most you want to spend per person, travel included?
4. Do you want me to ask for a workspace as well?

Once I have these I will write to the hotel and show you the message before it goes out.`,
  // Questions for somebody else: these stay a list.
  interview: `Here are five questions for the interview with Grace:

1. What made you leave your last team?
2. How do you decide what not to build?
3. Which review of your work taught you the most?
4. When did you last change your mind?
5. What would you ask us?`,
  sky: `Sunlight is made of all colours. Air scatters the short, blue waves far more than the long, red ones, so blue light reaches your eyes from every direction.\n\nAt sunset the light crosses much more air. Most of the blue has been scattered away by then, and what is left looks red.`,
  schedule: `The day in short:\n\n${table(['Time', 'What', 'Where'], [['09:00', 'Welcome', 'Main room'], ['10:30', 'Workshops', 'Two rooms'], ['13:00', 'Lunch', 'Garden']])}\n\nI will send it to everyone tonight.`,
  compare: `Ljubljana is the best fit: it is the cheapest, and nobody has to travel for more than five hours.\n\n${ui({
    type: 'compare',
    title: 'Three places that fit your dates',
    criteria: [{ name: 'Cost', weight: 3 }, { name: 'Travel time', weight: 2 }, { name: 'Weather in May', weight: 1 }, { name: 'Room to work', weight: 2 }],
    options: [
      { name: 'Ljubljana', summary: 'Small, walkable, and most of you can come by train.', pros: ['Cheapest of the three at €383', 'Nobody travels over 5 hours'], cons: ['Rain on 13 days of an average May'], scores: { Cost: 9, 'Travel time': 9, 'Weather in May': 5, 'Room to work': 7 }, pick: true },
      { name: 'Valencia', summary: 'Beach afternoons, and a venue with one big room.', pros: ['Warm and dry in May', 'Workspace is next to the hotel'], cons: ['No direct flight for four of you'], scores: { Cost: 7, 'Travel time': 5, 'Weather in May': 9, 'Room to work': 9 } },
      { name: 'Lisbon', summary: 'The most to do in the evenings.', pros: ['Direct flights for ten people'], cons: ['Dearest hotel nights', 'The workspace closes at 18:00'], scores: { Cost: 5, 'Travel time': 7, 'Weather in May': 8, 'Room to work': 6 } },
    ],
  })}`,
  van: `Change any number to see what it does.\n\n${ui({
    type: 'calc',
    title: 'Loan for the van',
    inputs: [
      { name: 'price', label: 'Price', default: 28000, unit: '€' },
      { name: 'down', label: 'Paid up front', type: 'range', min: 0, max: 20000, step: 500, default: 6000, unit: '€' },
      { name: 'rate', label: 'Interest a year', type: 'range', min: 0, max: 12, step: 0.1, default: 5.4, unit: '%' },
      { name: 'years', label: 'Years', type: 'select', default: 5, options: [{ label: '3', value: 3 }, { label: '5', value: 5 }, { label: '7', value: 7 }] },
    ],
    outputs: [
      { name: 'm', label: 'Each month', formula: 'rate == 0 ? (price-down)/(years*12) : (price-down)*(rate/1200)/(1-(1+rate/1200)^(-years*12))', format: 'money', unit: '€', main: true },
      { label: 'Interest in total', formula: 'm*years*12-(price-down)', format: 'money', unit: '€' },
    ],
    chart: { kind: 'line', x: 'rate', y: 0 },
  })}`,
  print: `At £3 a copy, here is the cost with delivery.\n\n${ui({
    type: 'calc',
    title: 'Print run',
    inputs: [
      { name: 'copies', label: 'Catalogues', type: 'range', default: 120, min: 20, max: 220, step: 10 },
      { name: 'unit', label: 'Print cost per copy', default: 3, unit: '£', min: 0 },
      { name: 'postage', label: 'Delivery', default: 20, unit: '£', min: 0 },
    ],
    outputs: [
      { label: 'Total', formula: 'copies * unit + postage', format: 'money', unit: '£', main: true },
      { label: 'Per copy with delivery', formula: 'unit + postage / copies', format: 'money', unit: '£' },
    ],
    chart: { kind: 'line', x: 'copies', y: 0 },
  })}`,
  form: `I’ll need the following details.\n\n${ui({
    type: 'form',
    title: 'Request a new quote',
    fields: [
      { name: 'date', type: 'date', required: true, label: 'Delivery date' },
      { name: 'people', type: 'number', label: 'Copies', default: 120, required: true, min: 20, max: 220 },
      { name: 'finish', label: 'Finish', type: 'select', options: ['Matte', 'Silk'], required: true },
      { name: 'who', label: 'Contact', required: true },
      { name: 'more', label: 'Anything else', type: 'textarea' },
    ],
  })}`,
  laptopsBlock: `Four laptops for travel.\n\n${ui({ type: 'table', title: 'Laptops for travel', columns: ['Laptop', { label: 'Price', format: 'money', unit: '$' }, 'Battery', 'Weight', 'Screen'], rows: [['Aster 13', 1099, '18 h', '1.24 kg', '13.6"'], ['Birch X1', 1429, '14 h', '1.12 kg', '14"'], ['Cedar Go', 799, '11 h', '1.38 kg', '13"'], ['Delta Pro 14', 1999, '21 h', '1.61 kg', '14.2"']] })}`,
  tabs: `Two ways to see it.\n\n${ui({ type: 'tabs', tabs: [{ label: 'Summer', content: 'Warm.' }, { label: 'Winter', content: 'Cold, with **snow**.' }] })}\n\n${ui({ type: 'chart', kind: 'bar', title: 'Visitors', x: ['May', 'June', 'July'], series: [{ name: 'Visitors', data: [40, 70, 95] }] })}`,
}
