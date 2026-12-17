/**
 * Talking to (and provoking) people. Pure: no DOM, no Three.js.
 *
 * Every civilian has a persona derived from their id: a name, an archetype
 * (who they are and what they talk about), a temper and a warmth. What they
 * say depends on the persona, the district, the time of day and the state the
 * player is in (hurt, armed, wanted, notorious). Provoking escalates: timid
 * people back off, others insult you back, hotheads throw punches and the few
 * who carry a gun pull it.
 *
 * All lines are original to this game.
 */
import type { Rng } from '../core/rng';
import type { DistrictId } from '../world/city';
import { ageBandOf, sexOfFace, yearsOfFace, type AgeBandId } from '../core/personTraits';
import type { Job } from './lines/types';
import type { Key } from './lines/keys';

export interface Archetype {
  id: string;
  /** Shown with their name, e.g. "Marisol, barista". */
  label: string;
  /** Things they say when you chat. */
  talk: string[];
  /** Their comeback when insulted. */
  retort: string[];
}

export const ARCHETYPES: Archetype[] = [
  {
    id: 'barista', label: 'barista',
    talk: [
      "I've made four hundred oat lattes today and I can still smell them in my sleep.",
      'Pro tip: never order the seasonal special. It is just syrup with a marketing budget.',
      'My shift starts at five. In the morning. On purpose. Someone explain that to me.',
      'People tip better when it rains. Nobody knows why. I have theories.',
      "I'm saving up for a ceramics wheel. Coffee is the day job, pottery is the dream.",
      'The guy in the grey hoodie orders a large water every day and sits there for six hours. Respect.',
      "You look like a double shot kind of person. Am I wrong? I'm never wrong.",
      'If you ever need the bathroom code, it is the year the shop opened. Everyone guesses it eventually.',
    ],
    retort: ["I deal with worse than you before 7 a.m.", 'Wow. I hope your next coffee is lukewarm.', 'Cool. Say that to my manager, he loves feedback.'],
  },
  {
    id: 'tech', label: 'software engineer',
    talk: [
      "We're basically building a calendar app, but with feelings. Series B, baby.",
      "I haven't seen the sun since the reorg. Is it still yellow?",
      'My standup ran forty minutes. Nobody stood. Nobody was up.',
      'Do you also hear the word "synergy" in your nightmares, or is that just me?',
      'I commute two blocks on an electric scooter and I still complain about it.',
      'The free snacks at work are the only reason I own pants.',
      "Rent here is so high I'm thinking about living in the office. Legally. Ish.",
      'If the deploy fails tonight, I am moving to a farm. A goat farm.',
      "I'd tell you what my company does, but honestly, I'm still not sure.",
    ],
    retort: ['Okay. Logged. Ignored.', "That's a lot of energy for a Tuesday.", "I've had code reviews meaner than you."],
  },
  {
    id: 'retiree', label: 'retiree',
    talk: [
      'Forty years I lived on this street. Back then a sandwich cost a quarter and the fog was free.',
      'I walk to the water every morning. Doctor says it is good for my knees. My knees disagree.',
      'My grandson says I should get on the internet. I told him I was on it in 1995.',
      'You young people walk so fast. Where is everyone going? The water is not moving.',
      'There used to be a dance hall right where that bank is. Saturday nights were something.',
      'I feed the pigeons. Don\'t tell the sign that says not to. The sign and I have an understanding.',
      'Wear a jacket. It is never as warm as it looks in this city. Never.',
      'My late husband proposed on a cable car. It stopped halfway up the hill and he got nervous.',
    ],
    retort: ['I have outlived better men than you.', 'In my day we had manners. And worse insults, frankly.', 'Hah. Is that the best you have? Go home.'],
  },
  {
    id: 'student', label: 'student',
    talk: [
      "Midterms next week and I'm out here vibing. It's a strategy.",
      'I have three part-time jobs and one full-time anxiety.',
      "My roommate labels his eggs. Each egg. With a date.",
      "I'm majoring in philosophy, so I can't afford lunch but I can explain why.",
      'Library closes at midnight. I close at about nine.',
      'Do you know anywhere cheap to eat around here? Like, actually cheap. Not "cheap for here".',
      'My professor says I have potential. I say she should see me after coffee.',
      "Group project. Four people. One of them is me doing everything. Classic.",
    ],
    retort: ["That's not even original.", 'Okay boomer. Or whatever you are.', "I'm too broke to care what you think."],
  },
  {
    id: 'fisher', label: 'fisherman',
    talk: [
      'Crab season opens soon. Then I don\'t sleep for a month. Best month of the year.',
      'The sea lions on Pier 7 stole my lunch again. Grown animal. Took the whole bag.',
      'Fog rolls in at four like clockwork. You learn to read it or you get lost out there.',
      'Tourists ask if the fish is fresh. Buddy, it was swimming this morning. It was angrier than you.',
      "Thirty years on the water and I still get seasick on bad days. Don't tell anyone.",
      'Gulls are just flying lawyers. They\'ll take everything you own and scream about it.',
      "Diesel's gone up again. Every year the fish get smaller and the fuel gets pricier.",
    ],
    retort: ["I've been yelled at by better-looking storms.", "Say that on my boat. I dare you.", "You smell worse than my catch, and that's saying something."],
  },
  {
    id: 'busker', label: 'street musician',
    talk: [
      "I know four songs and I play them very confidently. That's the whole act.",
      'Somebody once tipped me a sandwich. Still the best gig I ever had.',
      'Acoustics on this corner are perfect. The bank building bounces the sound right back.',
      'You want a request? I can do anything, as long as it is one of my four songs.',
      'Rainy days are tough. Wet guitar, wet me, dry hat. The hat stays empty.',
      'I was almost famous once. Opened for a band that opened for a band you might know.',
      "Don't clap too loud, the guy upstairs throws shoes.",
    ],
    retort: ["Critic, huh? Get in line.", "I'll write a song about you. It'll be short.", 'Your loss, man. This is art.'],
  },
  {
    id: 'nurse', label: 'nurse',
    talk: [
      "Twelve-hour shift. I'm running on vending machine crackers and spite.",
      'Wear a helmet on those scooters. I am begging you. I am begging the whole city.',
      'Bayview Medical is busy tonight. Full moon. It is always the full moon.',
      'You learn to sleep anywhere. I once napped standing up in the elevator.',
      "If you ever end up in my ER, please don't tell me how it happened. I already know it was dumb.",
      "My feet hurt in places I didn't know feet had.",
      'Hydrate. Seriously. Half my patients just forgot water exists.',
    ],
    retort: ["I've been thrown up on by nicer people.", "Careful. I know where all your important organs are.", "I'm too tired for this. Move."],
    },
  {
    id: 'chef', label: 'line cook',
    talk: [
      "Kitchen's a hundred degrees and the fryer has opinions.",
      'Ever had sourdough from the Wharf? The starter is older than both of us.',
      'I burned my arm on the flat top so many times it\'s basically a map now.',
      'Family meal is the only time I eat sitting down.',
      "Customers ask for it 'medium well, but pink'. Sir. Pick a lane.",
      'The noodle place on Lantern Row is the best in the city. Do not tell them I said that.',
      "When I open my own place, it's going to be six tables and no substitutions.",
    ],
    retort: ['Chef has called me worse. In two languages.', "You wouldn't last a single dinner rush.", "Go eat something. You're cranky."],
  },
  {
    id: 'courier', label: 'delivery rider',
    talk: [
      'Up that hill with eleven pizzas. My legs filed a complaint.',
      'The app says six minutes. The hill says twenty. The hill always wins.',
      'Doormen in the Financial District will not let you past the lobby. I leave everything with the plant.',
      'Best tip I ever got was a hundred bucks and a hug. Worst was a coupon for the same app.',
      'Watch out for the cable car tracks on a bike. I learned that one the hard way.',
      "Rain doubles the orders and halves the visibility. Big money, bigger bruises.",
      "If you see a bike with a cooler box flying past, that's me. Don't step out.",
    ],
    retort: ["I'm on the clock, I don't have time to care.", 'One star for you, buddy.', "Rude. I'm still delivering faster than you walk."],
  },
  {
    id: 'artist', label: 'mural painter',
    talk: [
      'See that wall in Mission Flats? Three weeks, sixty cans, one very patient landlord.',
      "Everybody wants art until they see the invoice.",
      'Spray paint smell gets in your hair. My cat thinks I am a hardware store.',
      'The light here in the afternoon is unreal. Gold for about ten minutes, then fog.',
      "I'm working on a piece about the ocean. Or about loneliness. The ocean is lonely, so, both.",
      "A gallery downtown wants my stuff. A gallery. Me. I'm still processing it.",
      'If you ever find paint on your shoes around here, it might be mine. Sorry.',
    ],
    retort: ['Art is subjective. So is your face.', "I'll paint you. As a cautionary tale.", 'Wow. Edgy. Very gallery.'],
  },
  {
    id: 'lawyer', label: 'attorney',
    talk: [
      "I bill in six-minute increments. This conversation is costing someone money.",
      'My advice, free of charge: never say anything to the police without someone like me.',
      'I have four phones and they all hate me.',
      'The courthouse coffee is technically a crime. I may take the case.',
      'Contracts are just promises with fonts.',
      "I've seen people talk themselves into five years. Silence is golden. Literally, for me.",
      "If anyone ever asks, you were at home all night. Hypothetically.",
    ],
    retort: ['That sounds like defamation. Keep going.', "I'll remember your face.", 'Noted, and billable.'],
  },
  {
    id: 'founder', label: 'startup founder',
    talk: [
      "We're disrupting laundry. With an app. And a guy named Kevin who does the laundry.",
      "I pitched eleven investors this week. Twelve if you count my mom. She passed.",
      'Our burn rate is fine. Mostly. Okay, it is a bonfire.',
      "Do you want to try our beta? It's a social network for houseplants.",
      "Sleep is a growth opportunity I'm choosing not to take.",
      'My co-founder and I communicate exclusively through shared documents now.',
      "Valuation is a feeling, not a number. That's what I tell the board.",
    ],
    retort: ['Interesting take. Have you considered being wrong?', "I'm going to pivot away from this conversation.", "Love the passion. Hate everything else."],
  },
  {
    id: 'jogger', label: 'runner',
    talk: [
      'Hill repeats. Six of them. Nob Heights is a free gym with a view.',
      "Can't stop, heart rate zone. Okay I can stop. Hi.",
      'Marathon in March. I keep telling people so I can\'t back out.',
      'Best route is along the water at sunrise. Nobody around except the gulls and the regret.',
      'I eat a protein bar every hour. I am mostly protein bar now.',
      'If you see someone collapsed near the pier, it is probably me. Just nudge me.',
    ],
    retort: ['Cool, I ran past ruder.', 'Save your breath. You need it more than me.', "I'm literally running away from you."],
  },
  {
    id: 'construction', label: 'construction worker',
    talk: [
      "They're putting up another glass tower downtown. Twenty floors of offices nobody goes to.",
      "Lunch is at eleven. If I'm not eating by eleven-oh-one, someone's getting hurt.",
      "Union rules. Hard hats, steel toes, and fifteen-minute coffee breaks. Sacred.",
      "Built half the warehouses in Dogpatch. Every one leaks a little. That's character.",
      'Crane operators are wizards. I don\'t know how they do it. I don\'t want to know.',
      'You wake up at four in the morning for thirty years, you stop needing an alarm.',
      'Lift with your legs, kid. Your back only comes in one size.',
    ],
    retort: ['You want to say that again, closer?', "I carry rebar for a living. Think it over.", "Big words from a little guy."],
  },
  {
    id: 'unhoused', label: 'local',
    talk: [
      'Got a dollar? No? That\'s okay. Got a minute? People don\'t give minutes anymore.',
      'I used to be a sound engineer. Ask me about microphones. Nobody asks about microphones.',
      'That bench by the park is warm in the afternoon. Best seat in the city.',
      'The store clerks on this block are good people. They let you fill your water bottle.',
      'Police come round at night and move everyone along. Then we come back. It is a dance.',
      "City's got a thousand dollars of glass on every block and no public bathrooms.",
      "I know every alley in this neighbourhood. Shortcuts, hiding spots, the lot.",
    ],
    retort: ["I've been called worse by better.", "Say what you want. I'm still free.", 'You got a whole lot of house and no manners.'],
  },
  {
    id: 'tourist', label: 'tourist',
    talk: [
      'Excuse me, which way to the bridge? The big orange one. Or is it red? It looks red.',
      'Everyone said bring a jacket in summer. I did not bring a jacket. I bought three.',
      'We rode the cable car twice. My husband nearly fell off the side both times. He loved it.',
      "Is the clam chowder in a bread bowl actually good, or is it a trick?",
      'The hills! Nobody told me about the hills. My calves are crying.',
      "Could you take our picture? Just tap the big button. No, the other big button.",
      "We're from out of state. Back home, nobody walks. Here, everybody walks. Uphill.",
      'Is it safe here at night? Asking for my mother. She is right there, glaring at you.',
    ],
    retort: ['Wow, the locals really are friendly.', "I'm leaving a review about you.", 'We came all this way for this?'],
  },
  {
    id: 'skater', label: 'skater',
    talk: [
      'Rode down the big hill on Nob Heights once. Once. Still finding gravel in my elbow.',
      "Security guard at the plaza knows my name. We're basically friends. Who chase each other.",
      "New board, who dis. Fresh grip tape, smells like victory.",
      'Best spot in the city is behind the warehouses. Smooth concrete, zero people.',
      "My mom thinks I'm at the library. The library is a state of mind.",
      "Kickflip on flat ground, easy. Kickflip on a hill, that's how you meet a nurse.",
    ],
    retort: ["Yeah okay, try landing that one.", 'Whatever, dude.', "You're like, the opposite of rad."],
  },
  {
    id: 'preacher', label: 'street philosopher',
    talk: [
      'The fog comes for us all, friend. Some days slower than others.',
      'You ever notice how the city hums at night? That is the sound of a million people worrying.',
      'Money moves through this city like the tide. In, out, never yours for long.',
      "Everyone's in a hurry. The pigeons? Never. Learn from the pigeons.",
      "I've seen what people do when they think no one's watching. Somebody is always watching.",
      'The bay was here before the towers and will be here after. Sleep on that.',
      "You carry a heavy look, stranger. Lighten it, or it'll carry you.",
    ],
    retort: ['Anger is a coat that never fits.', 'I forgive you. Mostly.', 'Your words are wind, and I am a lighthouse.'],
  },
  {
    id: 'mechanic', label: 'mechanic',
    talk: [
      'Clutch on that thing sounds like a blender full of forks. Bring it by sometime.',
      "Everyone drives these hills in the wrong gear. I'm not complaining, it pays my rent.",
      "If your car makes a noise, it's trying to tell you something. Usually 'money'.",
      'Old muscle cars are the best. No computers, no beeping, just noise and bad decisions.',
      "Parking brake. On a hill. Always. I've towed too many cars out of shop windows.",
      'Fuel gauge on half the cars in this city lies. Fill up before you think you need to.',
    ],
    retort: ["I've loosened tighter nuts than you.", 'Your attitude needs an alignment.', 'Keep talking. Labor rate goes up.'],
  },
  {
    id: 'influencer', label: 'content creator',
    talk: [
      "Hold on, the light's perfect. Okay. Hi. Sorry, it's for the Loopr.",
      "I have forty thousand followers and none of them have ever helped me move.",
      "This street gets amazing engagement. Something about the murals.",
      'Do you think this angle makes the fog look intentional?',
      "I'm doing a series on hidden food spots. The trick is, they stop being hidden.",
      "If you see yourself in a video tomorrow, no you didn't.",
    ],
    retort: ['Oh, that is going straight in a video.', "Thanks for the content, honestly.", 'Ratio.'],
  },
  {
    id: 'security', label: 'security guard',
    talk: [
      "Night shift at a bank. Twelve cameras, one thermos and a crossword.",
      "People think the vault is the hard part. Nah. It's the boredom.",
      'Silent alarm goes straight to Precinct 6. You hear nothing. They hear everything.',
      'I keep an eye on everybody. Including you. Especially you, now that we\'re talking.',
      'The armored vans come through regular as rain. Those drivers are serious people.',
      "Best part of the job? The vending machine on floor three. It gives two candy bars sometimes.",
    ],
    retort: ["Careful. I've got a radio and nothing to do.", 'I get paid to be unimpressed.', "I'm writing that down. Literally."],
  },
  {
    id: 'sailor', label: 'dock worker',
    talk: [
      'Container ships come in at all hours. The cranes never sleep, so neither do we.',
      'Things fall off pallets at the docks sometimes. Nobody knows how. Nobody asks.',
      'Dogpatch Yards used to be all shipbuilding. Now it is half breweries.',
      'Salt gets in everything. My car, my boots, my bones.',
      "Union pays well. Back pays later.",
      "If you're looking for work down at the docks, don't. Unless you're looking for the other kind of work.",
    ],
    retort: ["Watch it. Docks are slippery.", "I've moved bigger problems than you with a forklift.", 'Big mouth, small boat.'],
  },
  {
    id: 'teacher', label: 'teacher',
    talk: [
      'Thirty kids, one stapler. The stapler is the real teacher.',
      'Field trip to the aquarium next week. Pray for me.',
      "I buy my own classroom supplies. I'm basically a charity with a pension.",
      "A seven-year-old asked me today if fog is just clouds being lazy. I said yes.",
      'Summer break is a myth told to keep morale up.',
      "Grading papers on the bus. Somebody's essay is about a dragon who does taxes. A plus.",
    ],
    retort: ['I have a detention slip with your name on it.', "I've heard better insults from fourth graders.", 'Inside voice, please.'],
  },
  {
    id: 'gamer', label: 'gamer',
    talk: [
      "Stayed up till four in a raid. Worth it. Mostly.",
      "Touching grass right now. Under protest.",
      'Ever played Rail Dash on the bus? It is how I keep my reflexes sharp.',
      "My setup has more RGB than this whole street at night.",
      "I'm only outside because the power went out.",
      "Speedrunning my errands. Current personal best: still bad.",
    ],
    retort: ['Skill issue.', 'Reported.', 'Okay, unsubscribe.'],
  },
  {
    id: 'conspiracy', label: 'local eccentric',
    talk: [
      "The fog is a government cooling system. Think about it. Why else is it always here at four?",
      "The cable cars don't run on cables. Where are the cables? Exactly.",
      'Every flamingo statue in this city was taken down for a reason. Ask yourself why.',
      'The sea lions are watching. They report to someone. Probably the gulls.',
      'Why does every bank have the same carpet? Coordination.',
      "I don't trust anyone who says 'have a nice day'. What do they know?",
    ],
    retort: ["That's exactly what they'd want you to say.", "Interesting. Who sent you?", "I'm writing your face down. In my book."],
  },
  {
    id: 'parent', label: 'parent',
    talk: [
      'Two kids, one stroller, zero sleep. Ask me anything about cartoons.',
      "Do you know a playground that isn't on a forty-degree hill?",
      'My toddler licked a pole today. A city pole. We are going to the doctor anyway, so.',
      "Daycare costs more than my rent. My rent costs more than a small car.",
      'I used to have hobbies. Now I have snack bags in every pocket.',
      "If you see a small shoe on the sidewalk, it's ours. They keep throwing it.",
    ],
    retort: ['I survive tantrums daily. Yours is cute.', "Language. There's a kid right here.", "I'm too tired to be offended."],
  },  // The jobs added with the voice-line banks (lines/types.ts JOBS): a few lines each here, the bulk in lines/civTalk.ts.
  { id: 'office', label: 'office worker', talk: ['Three meetings today about the meeting next week.', 'I eat lunch at my desk so the afternoon feels shorter. It does not.', 'Somebody microwaved fish on our floor again.'], retort: ["I'll circle back to that. Never.", "Noted. Filed. Ignored."] },
  { id: 'banker', label: 'banker', talk: ['Rates are up, morale is down. Normal week.', 'Everyone wants a loan, nobody wants to hear the word interest.', "I can't talk about work. Legally and also emotionally."], retort: ["You can't afford to talk to me like that.", 'I have seen your type at the counter.'] },
  { id: 'doctor', label: 'doctor', talk: ["Twenty-hour shift. If I blink too long I'll fall asleep standing.", 'Wear a helmet on those bikes. I am begging this whole city.', 'Half my patients are cable car injuries. Hold on to the rail.'], retort: ["I've had worse bedside manners from a stapler.", 'I hope you have good insurance.'] },
  { id: 'cabbie', label: 'cab driver', talk: ['Twenty years driving this city and the hills still surprise me.', 'Best fares are after the clubs close. Worst ones too.', 'Every app says take the avenue. Every app is wrong.'], retort: ["I've had drunks in the back with better manners.", 'Meter is running on this conversation.'] },
  { id: 'bartender', label: 'bartender', talk: ['I hear every secret in this city by midnight.', "If you can't order in one breath, you're not ready to order.", 'Tip jar is next to the register. Just saying.'], retort: ["You're cut off. From me. In general.", "I've thrown out bigger guys than you."] },
  { id: 'realtor', label: 'estate agent', talk: ["Cosy means small. Characterful means it leaks. You're welcome.", "Palm Crest is a seller's market. Every market is a seller's market.", 'Open house on Sunday. Free cookies, terrible parking.'], retort: ["I'll list your attitude as a fixer-upper.", "I've sold worse than you."] },
  { id: 'plumber', label: 'plumber', talk: ["Old houses, old pipes. Keeps me in business.", "Don't pour grease down the sink. I'm serious. I've seen things.", "Three call-outs today and they were all the same blocked drain."], retort: ['I fix clogs for a living. You are one.', 'Go on, keep talking. I charge by the hour.'] },
  { id: 'gardener', label: 'gardener', talk: ['Those hedges in Palm Crest take me a full day each.', 'Fog is good for the ferns. Bad for my knees.', "Everybody wants a lawn, nobody wants to water it."], retort: ['I prune things like you for a living.', 'Weeds talk like that too.'] },
  { id: 'cleaner', label: 'cleaner', talk: ['I clean offices at night. You would not believe the desks.', 'Nobody sees you when you push a cart. It is restful, honestly.', 'Three buildings tonight, then the bus home at dawn.'], retort: ["I've cleaned up worse than you.", 'Mind the wet floor on your way out.'] },
  { id: 'journalist', label: 'reporter', talk: ['There is always a story. Usually it is a pothole.', 'Police scanner has been busy tonight. Something is going on.', "Off the record? Everything I say is off the record. Until it isn't."], retort: ["That's going in my notebook.", 'Can I quote you on that?'] },
  { id: 'musician', label: 'musician', talk: ['Gig tonight at a bar with no stage. We play on the pool table.', 'Rehearsal space costs more than the gigs pay.', 'I have one song people know. I play it last, always.'], retort: ["You're flat. In every sense.", "I've been booed by better crowds."] },
  { id: 'dogwalker', label: 'dog walker', talk: ['Six dogs, one lead each, zero patience between them.', 'The big one pulls, the small one bites, the middle one is an angel.', 'I know every hydrant in this district personally.'], retort: ['Even the poodle has better manners.', 'Careful. Biscuit bites.'] },
  { id: 'retail', label: 'shop assistant', talk: ['On my feet nine hours and the customer is always right. Apparently.', 'If one more person asks if we have it in the back...', 'Sale starts tomorrow. Brace yourself.'], retort: ['Can I help you find the exit?', "I'm on break. From you."] },
  { id: 'electrician', label: 'electrician', talk: ['Half the streetlights downtown are on one old circuit. Do not tell anyone.', "Wiring in these old houses is held together with hope.", "Turned it off and on again. Fixed. Seventy bucks."], retort: ["You're all spark, no current.", 'I deal with live wires all day. You are not one.'] },
  { id: 'paramedic_offduty', label: 'off-duty paramedic', talk: ['Day off. Do not get hurt near me, I will still help, but I will sigh.', 'Most calls are falls. People forget the hills are steep.', "Always know where the nearest hospital is. Always."], retort: ["I've scraped tougher guys off the road.", 'Keep going. I know where the ambulance parks.'] },
  { id: 'gymrat', label: 'gym regular', talk: ['Leg day. I can barely walk. Worth it.', 'Protein, sleep, repeat. That is the whole secret.', 'You should come lift sometime. No offence.'], retort: ['Say that to my deadlift.', "I warm up with guys like you."] },
  { id: 'bookseller', label: 'bookseller', talk: ['Nobody reads anymore, they say. My rent says otherwise, barely.', 'The cat in my shop has more regulars than I do.', 'Every book here was loved once. Some still are.'], retort: ["I've read better villains than you.", 'How very first-draft of you.'] },
  { id: 'hairdresser', label: 'hairdresser', talk: ['Everyone tells their hairdresser everything. Everything.', 'Fog is the enemy of a good blow-dry.', 'I could fix that hair, you know. Just saying.'], retort: ['Your fringe is the real crime here.', "I've seen split ends with more class."] },
  { id: 'pilot', label: 'pilot', talk: ['From up there the city looks small and very foggy.', 'Jet lag means it is breakfast time for me. Somewhere.', 'Turbulence? You get used to it. Mostly.'], retort: ['I outrank you at thirty thousand feet.', "I've had rougher landings than this chat."] },
  { id: 'wildcard', label: 'local character', talk: ["I was the mayor once. For an afternoon. Nobody stopped me.", 'I have a plan for the fog. It involves a very big fan.', "Fear? Never met her. I've met her sister. Lovely woman."], retort: ["Bold words from a man standing near me.", "I've been insulted by seagulls with more style."] },
  { id: 'accountant', label: 'accountant', talk: ['Tax season. I have not seen daylight in a week.', 'Keep your receipts. All of them. Trust me.', 'Numbers never lie. People do, constantly.'], retort: ['I could audit you in my sleep.', 'Your attitude does not add up.'] },
];

/** Shopkeepers and clerks behind counters. */
const CLERK_TALK = [
  'Let me know if you need anything. Or nothing. Nothing is also good.',
  'We close when I say we close. Which is never. It is 24/7.',
  "Gas pump outside is cash or card, and it's cheaper than the one across town.",
  "The lottery scratchers are mostly dust and dreams. Mostly.",
  "We had a robbery last month. Guy got eleven dollars and a bag of chips. Worth it?",
  "If you're just warming up in here, buy a gum at least.",
  'The hot dogs have been rotating since Tuesday. I would not.',
  "Camera's always on, by the way. Just so you know. For everyone.",
];

/** Crew members on their corner. */
const GANG_TALK = [
  "You lost?",
  "This ain't a tour, friend.",
  "Keep walking. Nothing to see on this block.",
  "You buying or just looking? 'Cause we don't do looking.",
  "Who sent you?",
  "Nice night. Be a shame if you hung around for it.",
  "Cops don't come down here much. You'd do well to remember why.",
  "You know whose corner this is, right?",
  "Move along, man. Seriously.",
  "Don't make me ask twice.",
];
const GANG_WARN = ["Say that again. Go on.", "You've got about three seconds.", "Wrong block to run your mouth on.", "Boys, you hear this guy?"];
const GANG_ATTACK = ["That's it.", "Get him!", "You done now.", "Should've kept walking."];

/** Officers: polite, short, watching you. */
const COP_TALK = [
  "Evening. Keep it moving, please.",
  "Everything alright here?",
  'Can I help you with something?',
  "We've had some trouble in the area. Keep your eyes open.",
  "Don't make my shift longer than it needs to be.",
  "Station's that way if you need to report something.",
  "Nice night for staying out of trouble.",
];

const COP_WARN = [
  "Watch the tone. I'm not going to ask twice.",
  'You want to spend the night downtown? Keep going.',
  "Step back. Now.",
  "That's your one warning.",
];
/** An officer face to face with someone they're looking for. */
const COP_WANTED = [
  "Don't move! Get down on the ground!", "You're under arrest. Hands behind your head!", 'On your knees! Now!',
  "Turn around. Slowly. You're coming with me.", 'Hands where I can see them! Down on the ground!',
];
const COP_WANTED_ARMED = ['Drop the weapon! Drop it now!', 'Gun on the ground! Do it!', "Put it down or I'll put you down!"];
const COP_ARREST = ["That's it. Turn around, hands behind your back.", "Okay, you're coming with me.", 'Disorderly conduct. Hands where I can see them.'];

/** Context-flavoured openers. */
const GREET: Record<'morning' | 'day' | 'evening' | 'night', string[]> = {
  morning: ['Morning. Too early for small talk, but go on.', "Oh, hey. Haven't had my coffee yet.", 'Hi. Beautiful fog today, right?'],
  day: ['Hey there.', 'Afternoon.', 'Oh! Hi.', "What's up?"],
  evening: ['Evening.', 'Hey. Nice sunset, huh?', "Long day? Yeah, me too."],
  night: ["Kinda late to be chatting with strangers.", "You're out late.", 'Hey. Bit spooky out tonight.'],
};

const DISTRICT_TALK: Record<DistrictId, string[]> = {
  strip: ["The Wharf's all tourists in the day and sea lions at night.", "Smells like sourdough and diesel down here. I love it.", "The pier lights come on at dusk. Best show in town, and it's free."],
  downtown: ['Downtown empties out at six like someone pulled a plug.', "Every tower here has a bank in the lobby and a bank on the roof.", "The Financial District never sleeps. It just pretends to work."],
  heights: ['Nob Heights. Pretty houses, brutal hills.', "These Victorians are older than anyone's grandparents.", 'Park your car with the wheels turned to the curb up here, or it ends up in the bay.'],
  harbor: ['Dogpatch used to be all cranes and grease. Now it is cranes and craft beer.', 'Lots of things change hands at the docks after dark.', "Don't wander the yards at night unless you know people."],
  coral: ['Mission Flats has the best murals and the best burritos. Fight me.', 'Sun always comes out here first. Something about the hills.', "Every corner here's got a taqueria and an opinion."],
  canals: ['Mind the bikes on the bridges. They do not stop for anyone.', 'Houseboat rents are almost as bad as the canal houses now.', 'Every one of these houses leans a little. Nobody minds.'],
  westgate: ['The clock tower is never wrong. People set their watches by it.', 'Pubs on every corner and the river at the bottom of the hill.', "It's always about to rain in Westgate. Always."],
  palmcrest: ["Can't park on the street up here. They'll tow you before the engine cools.", 'Every hedge in Palm Crest has a security camera in it.', 'My neighbour has a car for every day of the week. Literally.'],
  lantern: ['Lantern Row is the oldest street in the city. The lanterns get lit every night.', 'Best dumplings are in the alley with no sign.', 'New Year here is fireworks for a week straight.'],
};

/** Friendly people sometimes pass on something useful. */
const TIPS = [
  'If you ever need cash safe from trouble, put it in the bank. Any ATM in a store works.',
  'Police come out of the stations. Precinct 6 is downtown. They never just appear.',
  'Store clerks press the alarm if you rob them, but it takes them a moment.',
  'Every corner store has a gas pump out front. Hold the nozzle till it clicks.',
  'Want somewhere to sleep it off? Apartments go up for sale on your phone, under Money.',
  'Office buildings keep cash in safes upstairs. Not that you heard it from me.',
  'Cameras inside stores send footage to the police. Shoot the camera first, or so I hear.',
  'Cops remember faces for a while after a chase. A disguise from the store helps.',
  "Parked cars on the side streets don't have keys. Hot-wiring takes a few seconds, and some have alarms.",
  "If you find a body, people call it in. Then the police comb the whole area.",
  'The armored van does its rounds now and then. Those guards are not paid enough to be heroes.',
  'Avoid the fifth floor of anything downtown. Executives. Worst people.',
];

/** Lines when you're bleeding / exhausted / starving. */
const ABOUT_YOU = {
  hurt: ["Whoa, you're bleeding. Bayview Medical is that way.", "You look like you lost a fight with a bus.", 'Should I call someone? You look awful.'],
  tired: ["You look like you haven't slept in a week.", "Go home and sleep, friend. Seriously."],
  hungry: ['You look hungry. The store sells sandwiches.', "Is that your stomach? It's louder than the cable car."],
  notorious: ["Wait... you're the one from the news. I didn't see anything. I don't know you.", "Oh no. Oh no. I've seen your face on TV.", "Please, I don't want trouble. I'm just walking."],
  wanted: ["There's police everywhere looking for someone. Is it you? It's you, isn't it.", 'You should not be standing here chatting right now.', "I'm not getting involved. Bye."],
  gun: ["Is that a gun? Okay. Okay. I'm leaving.", 'Put that away. Please. I have kids.', "Whoa, whoa. I don't want any trouble."],
};

/** What the player says when they provoke someone, by how far it has gone. */
const YOU_PROVOKE = [
  ['Nice shoes. Did you lose a bet?', 'You walk like a shopping cart with a bad wheel.', "What're you looking at?", 'Move. You\'re in my way.', 'Is that your face or are you holding it for someone?', 'You look like a parking ticket.'],
  ['I said, what are you looking at?', "You deaf? I'm talking to you.", "Go on, say something.", 'You got a problem with me?', "Walk away. I dare you.", "I've met friendlier pigeons."],
  ["Last chance to say sorry.", "You want to do something about it?", 'Come on then.', "Hit me. Go ahead.", "Nobody's coming to help you.", "I'll be here all day."],
];

const BACK_OFF = ["Sorry, sorry. My mistake.", "I don't want any trouble.", 'Okay. I\'m going. Have a good one.', "Whatever you say. Bye.", "Nope. Not today.", "Leave me alone, please."];
const SQUARE_UP = ["You want to go? Let's go.", "Wrong person, wrong day.", "Alright, you asked for it.", "Say that again. I dare you.", "Oh, you're done.", "Put 'em up."];
const PULL_GUN = ['Back up. Now. I mean it.', "You picked the wrong guy.", "I'm not playing with you.", "One more step."];
const PATIENCE_OUT = ["Okay, I've got to go.", 'Nice chatting. Bye now.', "I'm late for something. Anything.", "Alright, this is getting weird.", "I'm going to go stand somewhere else."];

/** Fallbacks for the situations the voice-line banks cover (used while a bank key is empty). */
const SITUATION: Record<string, string[]> = {
  gunPointed: ['Okay! Okay! Take it, take whatever you want!', "Please don't shoot. Please.", "I'm not moving. See? Not moving."],
  hurtByYou: ['You did this! Get away from me!', "Why would you do that? Why?", 'Stay back! Somebody help!'],
  hurtByYouLimb: ['My leg... you shot my leg!', "My arm! I can't feel my arm!", 'Get away! You already shot me!'],
  pleadForLife: ['Please. Please, I have a family.', "I won't say anything. I swear. Please.", 'Not again. Please, not again.'],
  hurtOther: ["Somebody hurt me... I need a doctor.", 'Did you see who did this? Call someone, please.', "I'm bleeding. I'm actually bleeding."],
  downed: ['Ugh... my head...', "Can't... get up...", 'Help... somebody...'],
  youDisguised: ["Have we met? You look like someone from the news. Sort of.", 'Nice hat. Very... anonymous.'],
  youInCar: ['Are you lost? You look lost.', "Nice car. Is it yours? Don't answer that."],
  youSwimming: ["Why are you soaking wet? Actually, don't tell me.", 'You fell in, didn\'t you. Everybody falls in.'],
  clerkGunOut: ["Whoa. Whoa. Let's all stay calm.", "Please, the till's right there. Just take it."],
  clerkWantedRefuse: ["Not today. There are police all over looking for you.", "I can't serve you. Please just go."],
  brushOff: ["Do I know you?", "Not interested.", 'Sorry, busy.', 'No thanks.'],
};

export type Reaction =
  | 'chat' // stops, faces you, chats
  | 'leave' // politely walks off
  | 'flee' // gets away from you
  | 'retort' // insults you back, then walks off
  | 'fight' // throws punches
  | 'gun' // pulls a gun
  | 'warn' // (police) a warning
  | 'arrest' // (police) you're under arrest
  | 'stay'; // can't go anywhere (lying hurt): says it and stays put

export interface Persona {
  name: string;
  archetype: Archetype;
  /** 0 calm .. 1 hothead. */
  temper: number;
  /** 0 cold .. 1 friendly and chatty. */
  warmth: number;
  /** As the renderer draws them (core/personTraits.ts): 0 man, 1 woman; age in years and its band. */
  sex: 0 | 1;
  years: number;
  age: AgeBandId;
  /** Their job (lines/types.ts JOBS): the archetype's id. */
  job: Job;
}

export interface TalkContext {
  /** Hour of the day 0..24. */
  hour: number;
  district: DistrictId;
  /** How many times you've talked to them recently. */
  talks: number;
  /** How many times you've provoked them recently. */
  provokes: number;
  wanted: number;
  notorious: boolean;
  gunOut: boolean;
  hurt: boolean;
  tired: boolean;
  hungry: boolean;
  /** Their side. */
  role: 'civ' | 'cop' | 'clerk' | 'gang';
  armed: boolean;
  brave: boolean;
  /** The gun is pointed at them (not just out). */
  aiming?: boolean;
  /** You hurt them lately (and was it an arm or a leg); someone else did; they're lying on the ground. */
  hurtByYou?: boolean;
  hurtByYouLimb?: boolean;
  hurtOther?: boolean;
  downed?: boolean;
  /** You: a disguise or a new outfit on; at a car window; soaking wet. */
  disguised?: boolean;
  inCar?: boolean;
  swimming?: boolean;
  /** As many bystanders as may fight you already do (heroes.ts HERO_MAX): nobody else squares up to a wanted man. */
  heroFull?: boolean;
  /**
   * They remember something you did (systems/witnessMemory.ts: the shoot-up they survived, the car you
   * took, the time you saved them...): its situation key and how they react. Beats the generic lines.
   */
  recall?: { key: Key; reaction: Reaction };
}

export interface Exchange {
  /** What the player says (provoking), if anything. */
  you?: string;
  them: string;
  reaction: Reaction;
  /** The bank key their line came from (lines/keys.ts), and the player's. */
  key: Key;
  youKey?: Key;
}

/**
 * Where a line comes from: the voice-line banks (lines/pick.ts) for this speaker, else one of the
 * fallback lines. `who` is 'you' for the player's own line (provoking). Default: a fallback line.
 */
export type Say = (key: Key, fallback: readonly string[], who?: 'them' | 'you') => string;

/** First names by sex (a few work for anyone). */
export const FIRST_M = [
  'Theo', 'Dante', 'Rafael', 'Gus', 'Omar', 'Kofi', 'Felix', 'Jun', 'Marcus', 'Tomas', 'Eli', 'Yusuf', 'Arlo', 'Hector', 'Bruno',
  'Desmond', 'Kenji', 'Ivo', 'Ray', 'Otis', 'Abel', 'Viktor', 'Ezra', 'Malik', 'Joaquin', 'Pete', 'Benny', 'Walter', 'Arturo',
  'Declan', 'Hamid', 'Rory', 'Stan', 'Lionel', 'Mateo', 'Ibrahim', 'Clive', 'Nico', 'Bernard', 'Teodor', 'Duncan', 'Kwame',
  'Sam', 'Sol', 'Lou', 'Wen',
];
export const FIRST_F = [
  'Marisol', 'Priya', 'Hana', 'Imani', 'Lucia', 'Bea', 'Rosa', 'Ana', 'Delphine', 'Ines', 'Nadia', 'Carmen', 'Mei', 'Zara', 'Lena',
  'Pilar', 'Aurelia', 'Farah', 'Esme', 'Mabel', 'Leilani', 'Noor', 'Dot', 'Tallulah', 'June', 'Rina', 'Odette', 'Saoirse', 'Grace',
  'Yara', 'Ingrid', 'Maeve', 'Talia', 'Corinne', 'Neha', 'Beatriz', 'Sunny', 'Agnes', 'Ruth', 'Gloria', 'Fatima', 'Keiko', 'Olga',
  'Sam', 'Cass', 'Lou', 'Wen',
];
/** Officers' surnames ("Officer Reyes"). */
export const SURNAMES = ['Reyes', 'Okafor', 'Brennan', 'Lindqvist', 'Park', 'Mendes', 'Doyle', 'Haddad', 'Novak', 'Fraser', 'Quinn', 'Achebe', 'Sato', 'Varga', 'Moreau', 'Kowalski'];

/** Small integer hash so personas are stable per person and per city. */
function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The archetypes there were before the job list grew: two people in three keep theirs. */
const OLD_JOBS = 26;
/** The jobs added after them (the wildcard comes on its own: isWildcard). */
const NEW_JOBS = 20;
const BY_ID = new Map(ARCHETYPES.map((a) => [a.id, a]));
const WILDCARD = BY_ID.get('wildcard')!;
const NEW_ARCH = ARCHETYPES.slice(OLD_JOBS).filter((a) => a.id !== 'wildcard');

/**
 * Is this person a wildcard (the wired, fearless street eccentric)? About 4% of people: more on the
 * Wharf, in Dogpatch and downtown at night, few in Palm Crest. Decided where and when they turn up
 * (sim.spawnPed), from a hash: no Rng draw.
 */
export function isWildcard(id: number, seed: number, district: DistrictId, hour: number): boolean {
  const night = hour >= 21 || hour < 5;
  const k = district === 'palmcrest' ? 0.25 : district === 'strip' || district === 'harbor' || district === 'downtown' ? (night ? 2.5 : 1.3) : 0.85;
  return hash(id ^ 0x3c6ef372, seed) % 10000 < 400 * k;
}

/** A job that fits the age: no 22-year-old retirees, no 75-year-old students or skaters. */
function fitJob(id: string, age: AgeBandId): string {
  if (id === 'retiree' && age !== 'old') return age === 'young' ? 'student' : 'parent';
  if ((id === 'student' || id === 'skater' || id === 'gamer' || id === 'influencer') && age === 'old') return 'retiree';
  return id;
}

/**
 * Who someone is: name (by sex), job, temper, warmth. `face`: their face seed (core/personTraits.ts
 * pedFace), so sex and age match what the renderer draws; `law`: an officer (a quarter are women).
 * Temper and warmth come from the same bits as ever (behaviour is unchanged).
 */
export function personaOf(id: number, seed: number, face = id * 31 + 7, law = false, wild = false): Persona {
  const h = hash(id, seed);
  const sex = sexOfFace(face, law);
  const years = yearsOfFace(face);
  const age = ageBandOf(years);
  const names = sex ? FIRST_F : FIRST_M;
  let a = ARCHETYPES[(h >>> 8) % OLD_JOBS];
  if ((h >>> 24) % 3 === 2) a = NEW_ARCH[hash(id ^ 0x5f3759df, seed) % NEW_JOBS];
  a = wild ? WILDCARD : BY_ID.get(fitJob(a.id, age)) ?? a;
  return {
    name: names[hash(id ^ 0x2545f491, seed) % names.length],
    archetype: a,
    temper: ((h >>> 16) & 255) / 255,
    warmth: ((h >>> 4) & 255) / 255,
    sex,
    years,
    age,
    job: a.id as Job,
  };
}

/** An officer's surname, stable per person. */
export function surnameOf(id: number, seed: number): string {
  return SURNAMES[hash(id ^ 0x0ff1ce, seed) % SURNAMES.length];
}

export function timeOfDay(hour: number): 'morning' | 'day' | 'evening' | 'night' {
  return hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 21 ? 'evening' : 'night';
}

/**
 * Have a chat. Things about the moment come first (they're hurt, a gun, you're wanted...), then the
 * usual chat. `say` draws each line from the banks (else a fallback line from `rng`).
 */
export function talkTo(p: Persona, c: TalkContext, rng: Rng, say?: Say): Exchange {
  const line: Say = say ?? ((_k, f) => rng.pick(f));
  const r = (key: Key, fallback: readonly string[], reaction: Reaction): Exchange => ({ them: line(key, fallback), reaction, key });
  if (c.role === 'cop') {
    // No small talk with a wanted suspect.
    if (c.wanted > 0) return c.gunOut ? r('copWantedArmed', COP_WANTED_ARMED, 'warn') : r('copWanted', COP_WANTED, 'warn');
    if (c.gunOut) return r('copWantedArmed', ['Drop it! Hands where I can see them!'], 'warn');
    return r('copChat', COP_TALK, c.talks >= 3 ? 'leave' : 'chat');
  }
  if (c.role === 'gang') {
    if (c.gunOut) return r('gangAttack', GANG_ATTACK, c.armed ? 'gun' : 'fight');
    return r(c.talks >= 2 ? 'gangWarn' : 'gangTalk', c.talks >= 2 ? GANG_WARN : GANG_TALK, c.talks >= 3 ? (c.armed ? 'gun' : 'fight') : 'warn');
  }
  const clerk = c.role === 'clerk';
  // A wildcard often stands their ground (a gun, a wanted man, even hurt): says their piece and stays.
  const wild = p.job === 'wildcard' && !clerk;
  const run = (): Reaction => (wild && rng.chance(0.5) ? 'chat' : 'flee');
  // Hurt and on the ground: they can't go anywhere.
  if (c.downed) return r('downed', SITUATION.downed, 'stay');
  // What they saw you do comes first: the shoot-up they lived through, the car, the time you helped.
  if (c.recall) return r(c.recall.key, RECALL_FALLBACK, c.recall.reaction);
  // You did this to them: fear and anger (with the gun still out: pleading).
  if (c.hurtByYou) {
    if (c.gunOut) return r('pleadForLife', SITUATION.pleadForLife, run());
    return c.hurtByYouLimb ? r('hurtByYouLimb', SITUATION.hurtByYouLimb, run()) : r('hurtByYou', SITUATION.hurtByYou, run());
  }
  // Things about you come first: a gun, being wanted, being notorious.
  if (c.gunOut) {
    if (clerk) return r('clerkGunOut', SITUATION.clerkGunOut, 'flee');
    return c.aiming ? r('gunPointed', SITUATION.gunPointed, run()) : r('seeGun', ABOUT_YOU.gun, run());
  }
  if (c.wanted > 0 && rng.chance(0.7)) {
    if (clerk) return r('clerkWantedRefuse', SITUATION.clerkWantedRefuse, 'flee');
    return c.wanted >= 4 ? r('knownWantedHigh', ABOUT_YOU.wanted, run()) : r('knownWanted', ABOUT_YOU.wanted, run());
  }
  if (c.notorious && rng.chance(0.6)) return r('notorious', ABOUT_YOU.notorious, run());
  // Someone else hurt them: they want help.
  if (c.hurtOther) return r('hurtOther', SITUATION.hurtOther, 'chat');
  if (clerk) return c.talks === 0 ? r('clerkWelcome', CLERK_TALK, 'chat') : r('clerkTalk', CLERK_TALK, 'chat');
  // Patience runs out (friendlier people chat longer).
  const patience = 2 + Math.round(p.warmth * 4);
  if (c.talks >= patience) return r('patienceOut', PATIENCE_OUT, 'leave');
  if (c.talks === 0) {
    if (c.hurt && rng.chance(0.7)) return r('youHurt', ABOUT_YOU.hurt, 'chat');
    if (c.swimming) return r('youSwimming', SITUATION.youSwimming, 'chat');
    if (c.disguised && rng.chance(0.4)) return r('youDisguised', SITUATION.youDisguised, 'chat');
    if (c.inCar && rng.chance(0.6)) return r('youInCar', SITUATION.youInCar, 'chat');
    if (p.warmth < 0.2) return r('brushOff', SITUATION.brushOff, 'leave');
    return r('greet', GREET[timeOfDay(c.hour)], 'chat');
  }
  if (c.tired && rng.chance(0.15)) return r('youTired', ABOUT_YOU.tired, 'chat');
  if (c.hungry && rng.chance(0.15)) return r('youHungry', ABOUT_YOU.hungry, 'chat');
  const x = rng.next();
  if (x < 0.14) return r('district', DISTRICT_TALK[c.district], 'chat');
  if (x < 0.2) return r('weather', p.archetype.talk, 'chat');
  if (x < 0.2 + 0.12 * p.warmth) return r('tip', TIPS, 'chat');
  return r('smalltalk', p.archetype.talk, 'chat');
}

const PROVOKE_KEYS: Key[] = ['youProvoke1', 'youProvoke2', 'youProvoke3'];

/**
 * Provoked by someone wanted or infamous: the chance an ordinary person fights back rather than run.
 * Only the hot-tempered (and the brave) ever do: ~11% of people over the whole temper range, a bit
 * more each time you push, a bit less facing a city-wide manhunt; never over PROVOKE_FIGHT_MAX.
 */
export const PROVOKE_FIGHT_MAX = 0.45;
export function provokeFightChance(temper: number, brave: boolean, provokes: number, wanted: number): number {
  const nerve = (temper - 0.55) * 0.9 + (brave ? 0.15 : 0) + Math.min(2, provokes) * 0.05 - (wanted >= 5 ? 0.05 : 0);
  return Math.max(0, Math.min(PROVOKE_FIGHT_MAX, nerve));
}

/** Pick a fight (with words). */
export function provoke(p: Persona, c: TalkContext, rng: Rng, say?: Say): Exchange {
  const line: Say = say ?? ((_k, f) => rng.pick(f));
  const tier = Math.min(2, c.provokes);
  const youKey = PROVOKE_KEYS[tier];
  const you = line(youKey, YOU_PROVOKE[tier], 'you');
  const r = (key: Key, fallback: readonly string[], reaction: Reaction): Exchange => ({ you, youKey, them: line(key, fallback), reaction, key });
  if (c.role === 'cop') {
    if (c.wanted > 0) return c.gunOut ? r('copWantedArmed', COP_WANTED_ARMED, 'warn') : r('copWanted', COP_WANTED, 'warn');
    if (c.provokes >= 2) return r('copArrest', COP_ARREST, 'arrest');
    return r('copWarn', COP_WARN, 'warn');
  }
  if (c.role === 'gang') {
    // They don't back down on their own corner.
    if (c.provokes >= 1 || c.gunOut) return r('gangAttack', GANG_ATTACK, c.armed ? 'gun' : 'fight');
    return r('gangWarn', GANG_WARN, 'warn');
  }
  if (c.recall) return r(c.recall.key, RECALL_FALLBACK, c.recall.reaction);
  if (c.role === 'clerk') return c.provokes >= 1 ? r('retort', ['Get out of my store.'], 'retort') : r('retort', p.archetype.retort, 'retort');
  // Nobody squares up to someone holding a gun.
  if (c.gunOut) return r(c.aiming ? 'gunPointed' : 'seeGun', ABOUT_YOU.gun, 'flee');
  // A wanted (or infamous) man picking a fight: most people get away from him. A few with a temper
  // and some nerve square up or pull a gun (the sim holds them to the have-a-go cap: heroes.ts, else
  // they run after all); a wildcard may just give it back.
  if (c.wanted > 0 || c.notorious) {
    if (p.job === 'wildcard' && rng.chance(0.5)) return r('retort', p.archetype.retort, 'retort');
    const fight = provokeFightChance(p.temper, c.brave, c.provokes, c.wanted);
    if (rng.next() < fight && !c.heroFull) {
      return c.armed && p.temper > 0.6 ? r('pullGun', PULL_GUN, 'gun') : r('squareUp', SQUARE_UP, 'fight');
    }
    return c.wanted >= 4 ? r('knownWantedHigh', ABOUT_YOU.wanted, 'flee') : r('backOff', BACK_OFF, 'flee');
  }
  // How likely they escalate: temper, nerve, and how far you've pushed.
  const heat = p.temper * 0.8 + (c.brave ? 0.3 : 0) + c.provokes * 0.22;
  if (c.armed && heat > 0.9 && rng.chance(0.5 + c.provokes * 0.2)) return r('pullGun', PULL_GUN, 'gun');
  if (heat > 0.75 && rng.chance(0.4 + c.provokes * 0.25)) return r('squareUp', SQUARE_UP, 'fight');
  if (p.temper < 0.3 || (c.provokes >= 2 && heat < 0.75)) return r('backOff', BACK_OFF, p.temper < 0.15 ? 'flee' : 'leave');
  return r('retort', p.archetype.retort, 'retort');
}

/** Said if a memory key has no line that fits (never, with the banks loaded). */
const RECALL_FALLBACK: readonly string[] = ['I saw what you did.', "I know who you are. I was there.", 'Please. Not again.'];

/** The fallback lines for a bank key (the old built-in lines), for barks before the banks are filled. */
export function fallbackLines(key: Key): readonly string[] {
  return SITUATION[key] ?? EMPTY;
}
const EMPTY: readonly string[] = [];

/** Rough count of distinct lines available (for the curious). */
export function lineCount(): number {
  let n = GANG_TALK.length + GANG_WARN.length + GANG_ATTACK.length + CLERK_TALK.length + COP_TALK.length + COP_WARN.length + COP_ARREST.length + COP_WANTED.length + COP_WANTED_ARMED.length + TIPS.length + BACK_OFF.length + SQUARE_UP.length + PULL_GUN.length + PATIENCE_OUT.length;
  for (const a of ARCHETYPES) n += a.talk.length + a.retort.length;
  for (const g of Object.values(GREET)) n += g.length;
  for (const d of Object.values(DISTRICT_TALK)) n += d.length;
  for (const l of Object.values(ABOUT_YOU)) n += l.length;
  for (const l of Object.values(SITUATION)) n += l.length;
  for (const t of YOU_PROVOKE) n += t.length;
  return n;
}
