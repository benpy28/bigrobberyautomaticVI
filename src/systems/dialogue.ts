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
  },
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

export type Reaction =
  | 'chat' // stops, faces you, chats
  | 'leave' // politely walks off
  | 'flee' // gets away from you
  | 'retort' // insults you back, then walks off
  | 'fight' // throws punches
  | 'gun' // pulls a gun
  | 'warn' // (police) a warning
  | 'arrest'; // (police) you're under arrest

export interface Persona {
  name: string;
  archetype: Archetype;
  /** 0 calm .. 1 hothead. */
  temper: number;
  /** 0 cold .. 1 friendly and chatty. */
  warmth: number;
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
}

export interface Exchange {
  /** What the player says (provoking), if anything. */
  you?: string;
  them: string;
  reaction: Reaction;
}

const FIRST = [
  'Marisol', 'Theo', 'Priya', 'Dante', 'Hana', 'Rafael', 'Imani', 'Gus', 'Wen', 'Lucia', 'Omar', 'Bea', 'Kofi', 'Rosa', 'Felix', 'Ana',
  'Jun', 'Delphine', 'Marcus', 'Ines', 'Tomas', 'Nadia', 'Eli', 'Sol', 'Yusuf', 'Carmen', 'Arlo', 'Mei', 'Hector', 'Zara', 'Bruno',
  'Lena', 'Desmond', 'Pilar', 'Kenji', 'Aurelia', 'Ivo', 'Farah', 'Lou', 'Esme', 'Ray', 'Mabel', 'Otis', 'Leilani', 'Sam', 'Noor',
  'Abel', 'Dot', 'Viktor', 'Tallulah', 'Cass', 'Ezra', 'June', 'Malik', 'Rina', 'Joaquin', 'Odette', 'Pete', 'Saoirse', 'Benny',
];

/** Small integer hash so personas are stable per person and per city. */
function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function personaOf(id: number, seed: number): Persona {
  const h = hash(id, seed);
  return {
    name: FIRST[h % FIRST.length],
    archetype: ARCHETYPES[(h >>> 8) % ARCHETYPES.length],
    temper: ((h >>> 16) & 255) / 255,
    warmth: ((h >>> 4) & 255) / 255,
  };
}

function timeOfDay(hour: number): 'morning' | 'day' | 'evening' | 'night' {
  return hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 21 ? 'evening' : 'night';
}

/** Have a chat. */
export function talkTo(p: Persona, c: TalkContext, rng: Rng): Exchange {
  if (c.role === 'cop') {
    // No small talk with a wanted suspect.
    if (c.wanted > 0) return { them: rng.pick(c.gunOut ? COP_WANTED_ARMED : COP_WANTED), reaction: 'warn' };
    if (c.gunOut) return { them: 'Drop it! Hands where I can see them!', reaction: 'warn' };
    return { them: rng.pick(COP_TALK), reaction: c.talks >= 3 ? 'leave' : 'chat' };
  }
  if (c.role === 'gang') {
    if (c.gunOut) return { them: rng.pick(GANG_ATTACK), reaction: c.armed ? 'gun' : 'fight' };
    return { them: rng.pick(c.talks >= 2 ? GANG_WARN : GANG_TALK), reaction: c.talks >= 3 ? (c.armed ? 'gun' : 'fight') : 'warn' };
  }
  // Things about you come first: a gun, being wanted, being notorious.
  if (c.gunOut) return { them: rng.pick(ABOUT_YOU.gun), reaction: 'flee' };
  if (c.wanted > 0 && rng.chance(0.7)) return { them: rng.pick(ABOUT_YOU.wanted), reaction: 'flee' };
  if (c.notorious && rng.chance(0.6)) return { them: rng.pick(ABOUT_YOU.notorious), reaction: 'flee' };
  if (c.role === 'clerk') return { them: rng.pick(CLERK_TALK), reaction: 'chat' };
  // Patience runs out (friendlier people chat longer).
  const patience = 2 + Math.round(p.warmth * 4);
  if (c.talks >= patience) return { them: rng.pick(PATIENCE_OUT), reaction: 'leave' };
  if (c.talks === 0) {
    if (c.hurt && rng.chance(0.7)) return { them: rng.pick(ABOUT_YOU.hurt), reaction: 'chat' };
    if (p.warmth < 0.2) return { them: rng.pick(["Do I know you?", "Not interested.", 'Sorry, busy.', 'No thanks.']), reaction: 'leave' };
    const g = rng.pick(GREET[timeOfDay(c.hour)]);
    return { them: g, reaction: 'chat' };
  }
  if (c.tired && rng.chance(0.15)) return { them: rng.pick(ABOUT_YOU.tired), reaction: 'chat' };
  if (c.hungry && rng.chance(0.15)) return { them: rng.pick(ABOUT_YOU.hungry), reaction: 'chat' };
  const r = rng.next();
  if (r < 0.18) return { them: rng.pick(DISTRICT_TALK[c.district]), reaction: 'chat' };
  if (r < 0.18 + 0.12 * p.warmth) return { them: rng.pick(TIPS), reaction: 'chat' };
  return { them: rng.pick(p.archetype.talk), reaction: 'chat' };
}

/** Pick a fight (with words). */
export function provoke(p: Persona, c: TalkContext, rng: Rng): Exchange {
  const tier = Math.min(2, c.provokes);
  const you = rng.pick(YOU_PROVOKE[tier]);
  if (c.role === 'cop') {
    if (c.wanted > 0) return { you, them: rng.pick(c.gunOut ? COP_WANTED_ARMED : COP_WANTED), reaction: 'warn' };
    if (c.provokes >= 2) return { you, them: rng.pick(COP_ARREST), reaction: 'arrest' };
    return { you, them: rng.pick(COP_WARN), reaction: 'warn' };
  }
  if (c.role === 'gang') {
    // They don't back down on their own corner.
    if (c.provokes >= 1 || c.gunOut) return { you, them: rng.pick(GANG_ATTACK), reaction: c.armed ? 'gun' : 'fight' };
    return { you, them: rng.pick(GANG_WARN), reaction: 'warn' };
  }
  if (c.role === 'clerk') return { you, them: c.provokes >= 1 ? 'Get out of my store.' : rng.pick(p.archetype.retort), reaction: 'retort' };
  // Nobody squares up to someone holding a gun.
  if (c.gunOut) return { you, them: rng.pick(ABOUT_YOU.gun), reaction: 'flee' };
  // How likely they escalate: temper, nerve, and how far you've pushed.
  const heat = p.temper * 0.8 + (c.brave ? 0.3 : 0) + c.provokes * 0.22;
  if (c.armed && heat > 0.9 && rng.chance(0.5 + c.provokes * 0.2)) return { you, them: rng.pick(PULL_GUN), reaction: 'gun' };
  if (heat > 0.75 && rng.chance(0.4 + c.provokes * 0.25)) return { you, them: rng.pick(SQUARE_UP), reaction: 'fight' };
  if (p.temper < 0.3 || (c.provokes >= 2 && heat < 0.75)) return { you, them: rng.pick(BACK_OFF), reaction: p.temper < 0.15 ? 'flee' : 'leave' };
  return { you, them: rng.pick(p.archetype.retort), reaction: 'retort' };
}

/** Rough count of distinct lines available (for the curious). */
export function lineCount(): number {
  let n = GANG_TALK.length + GANG_WARN.length + GANG_ATTACK.length + CLERK_TALK.length + COP_TALK.length + COP_WARN.length + COP_ARREST.length + COP_WANTED.length + COP_WANTED_ARMED.length + TIPS.length + BACK_OFF.length + SQUARE_UP.length + PULL_GUN.length + PATIENCE_OUT.length;
  for (const a of ARCHETYPES) n += a.talk.length + a.retort.length;
  for (const g of Object.values(GREET)) n += g.length;
  for (const d of Object.values(DISTRICT_TALK)) n += d.length;
  for (const l of Object.values(ABOUT_YOU)) n += l.length;
  for (const t of YOU_PROVOKE) n += t.length;
  return n;
}
