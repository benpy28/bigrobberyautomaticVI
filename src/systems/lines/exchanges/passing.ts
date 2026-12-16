/**
 * Someone walks into the player (bumpIntoYou) and passing remarks aimed at him (passerbyRemark).
 * All lines original to this game.
 */
import type { LineSet } from '../types';

export const BUMP_INTO_YOU: LineSet[] = [
  {
    lines: [
      "Oh, sorry. Didn't see you there.",
      "Sorry, my fault. Wasn't looking.",
      "Whoa. Sorry, sorry.",
      "Excuse me. Sorry about that.",
      "My bad. Head in the clouds today.",
      "Oops. You alright?",
      "Sorry, I was reading a text.",
      "Ah, sorry, these pavements are too narrow.",
      "Pardon me. Bit of a rush.",
      "Sorry. Still half asleep.",
      "Oh. Hi. Sorry. Bye.",
      "Sorry about that. Busy street.",
      "That was me, wasn't it? Sorry.",
      "Oof. Sorry, friend.",
      "Excuse me, coming through. Sorry.",
      "Did I get your foot? Sorry.",
      "Sorry, I'm all over the place today.",
      "Whoops. My fault entirely.",
      "Sorry, the bag swung.",
      "Oh, pardon. Didn't mean to.",
    ],
  },
  {
    when: { temper: 'calm' },
    lines: [
      "Oh goodness, I'm so sorry. Are you okay?",
      "I'm so sorry, I wasn't looking at all.",
      "Sorry, sorry. Let me get out of your way.",
      "Oh dear. My apologies. Clumsy me.",
      "That's entirely my fault. Sorry.",
      "Oh, I'm such a klutz. Sorry about that.",
      "I do apologise. Have a lovely day.",
      "No harm done, I hope? Sorry.",
    ],
  },
  {
    when: { temper: 'hot' },
    lines: [
      "Hey! Watch where you're going!",
      "Are you blind? Look up!",
      "Oi! Eyes on the road, mate. The pavement. Whatever.",
      "Do that again and see what happens.",
      "You want to walk through me? Go on, try.",
      "Seriously? There's a whole pavement.",
      "Watch it, pal.",
      "What's your problem?",
      "Move. I'm in a hurry.",
      "You did that on purpose.",
      "Unbelievable. People round here.",
      "Out of my way.",
      "Nice one. Real smooth.",
      "Next time, walk round me.",
      "Do you own the street or something?",
      "Look where you're going, idiot.",
      "That's my shoulder you just walked through.",
      "Back up. Now.",
    ],
  },
  {
    when: { temper: 'hot', sex: 'm' },
    lines: [
      "You want a problem, buddy? Because you've just found one.",
      "Bump into me again and you'll be picking yourself up off the floor.",
      "Hey. Hey! I'm talking to you. Say sorry.",
      "Big man, walking into people. Real big man.",
    ],
  },
  {
    when: { temper: 'hot', sex: 'f' },
    lines: [
      "Excuse you!",
      "Wow. Not even a sorry? Lovely.",
      "Do you mind? I've got coffee here.",
      "You nearly knocked my phone out of my hand.",
    ],
  },
  {
    when: { warmth: 'cold' },
    lines: [
      "Ugh.",
      "Watch it.",
      "Typical.",
      "Great. Just great.",
      "Move.",
      "Whatever.",
    ],
  },
  {
    when: { warmth: 'warm' },
    lines: [
      "Ha, we've got to stop meeting like this.",
      "Oops, hello! Sorry, I'm a walking disaster today.",
      "Sorry, love. My fault. Have a good one.",
      "Whoa, we nearly danced there. Sorry.",
      "That's my bump for the day. Sorry.",
    ],
  },
  {
    when: { age: 'old' },
    lines: [
      "Oh! Careful, young man. These old bones don't bounce.",
      "Steady on. I nearly went over.",
      "In my day we said excuse me.",
      "Mind the stick, son. Mind the stick.",
      "Slow down, slow down. Where's the fire?",
      "Oh, my shopping. Never mind. It's only eggs.",
      "You young people never look where you're going.",
      "Sorry, dear. I'm not as quick as I was.",
    ],
  },
  {
    when: { age: 'young' },
    lines: [
      "Oh, my bad, bro.",
      "Sorry, man. Didn't see you.",
      "Bro, chill. Sorry, sorry.",
      "Yo, watch it. Joking. Sorry.",
      "Whoa, sorry. I was looking at my phone.",
      "Oops. That's on me.",
      "Dude, my headphones. Sorry, I didn't hear you.",
    ],
  },
  {
    when: { job: ['courier', 'jogger'] },
    lines: [
      "Sorry! On the clock!",
      "Can't stop, sorry!",
      "Sorry, mate, I'm late for a drop.",
      "Sorry, running. Literally.",
    ],
  },
  {
    when: { job: ['office', 'lawyer', 'banker', 'accountant'] },
    lines: [
      "Sorry, late for a meeting.",
      "Excuse me. On a call. Sorry.",
      "Mind the briefcase. Sorry.",
    ],
  },
  {
    when: { job: 'tourist' },
    lines: [
      "Oh, sorry! I was looking at the map.",
      "Pardon! The street, it is so busy here.",
    ],
  },
  {
    when: { job: 'construction' },
    lines: [
      "Easy, mate. I'm carrying.",
      "Watch out. Hard hat area. Well, it should be.",
    ],
  },
  {
    when: { job: 'parent' },
    lines: [
      "Sorry, I was chasing my kid.",
      "So sorry. I've got a toddler somewhere and two bags.",
    ],
  },
  {
    when: { job: 'barista' },
    lines: [
      "Careful, there's coffee. Was coffee. Sorry.",
    ],
  },
  {
    when: { job: 'preacher' },
    lines: [
      "Forgive me, brother. As I forgive you.",
    ],
  },
  {
    when: { job: 'unhoused' },
    lines: [
      "Easy now. Got any change while you're here?",
    ],
  },
  {
    when: { job: 'skater' },
    lines: [
      "Whoa, sorry. Board's got a mind of its own.",
    ],
  },
  {
    when: { time: 'night' },
    lines: [
      "Whoa. Sorry. Long night.",
      "Sorry, mate. I've had a few.",
      "Oops. The pavement moved.",
      "Sorry. I think I'm drunk. I'm definitely drunk.",
      "Didn't see you. It's dark. And I'm tired.",
    ],
  },
  {
    when: { weather: 'rain' },
    lines: [
      "Sorry, I can't see a thing under this hood.",
      "Sorry, umbrella. Did I get your eye?",
    ],
  },
  {
    when: { minStars: 1 },
    lines: [
      "Sorry. Wait. You're. Never mind. Sorry.",
      "Oh. Oh no. Sorry, I'll go.",
    ],
  },
];

export const PASSERBY_REMARK: LineSet[] = [
  {
    lines: [
      "Nice jacket, by the way.",
      "Love the shoes, man.",
      "Cheer up. Might never happen.",
      "Lovely day for it.",
      "Afternoon.",
      "Alright?",
      "Looking sharp.",
      "You look like you've had a long week.",
      "Nice look. Very mysterious.",
      "Brave choice, that outfit.",
      "Is that the fashion now? Okay.",
      "Someone's in a hurry.",
      "Slow down, it's not a race.",
      "Your shoelace is undone. Kidding.",
      "You've got something on your shirt. No, the other side.",
      "Smile. It's free.",
      "Big plans today?",
      "Off somewhere nice?",
      "Busy, busy.",
      "Hey, stranger.",
      "You look like my cousin. He's in prison.",
      "You look like you know where you're going. Rare round here.",
      "Nice to see a man who walks with purpose.",
      "That's a lot of walking. Get a bike.",
      "Ooh, someone's dressed to impress.",
      "Mind the dog mess. Just there.",
      "Watch your step. Pavement's cracked.",
      "Don't forget to look both ways.",
      "Keep it up, champ.",
      "Morning, noon or night, you look the same. Tired.",
      "Has anyone told you you look like a bus driver? You do.",
      "Love the confidence.",
      "Big shoulders. You box?",
      "You need a shave, friend.",
      "That's a serious face for a nice day.",
      "Go on, then. Don't let me stop you.",
      "You lost? You look lost.",
      "Nice watch. Real?",
      "Looking for someone?",
      "Same jacket as yesterday, eh?",
      "Bit underdressed for this part of town.",
      "Bit overdressed for this part of town.",
      "Careful, the pigeons are bold today.",
      "Big man coming through.",
      "You've got the look of a man with a plan.",
    ],
  },
  {
    when: { district: 'palmcrest' },
    lines: ["You're not from round here, are you?", "Are you delivering something?"],
  },
  {
    when: { district: ['harbor', 'coral'] },
    lines: ["New face. Don't see many of those.", "Watch your pockets round here, friend."],
  },
  {
    when: { district: 'strip' },
    lines: ["Fresh chowder, just down there! Best on the Wharf!", "Mind the seagulls, they'll have your hat."],
  },
  {
    when: { district: 'downtown' },
    lines: ["Nice to see someone not in a suit."],
  },
  {
    when: { district: 'lantern' },
    lines: ["Hungry? Dumplings, two doors down."],
  },
  {
    when: { age: 'old' },
    lines: [
      "Stand up straight, young man.",
      "Get a haircut, son.",
      "In my day we wore a hat.",
      "You'll catch your death dressed like that.",
      "Lovely to see a young man out and about.",
      "Tuck your shirt in.",
    ],
  },
  {
    when: { age: 'young' },
    lines: [
      "Fit is clean, bro.",
      "Drip. Okay. I see you.",
      "Bro's dressed like a dad.",
      "Respect the walk, man.",
      "Yo, nice kicks.",
      "Who dressed you, man? Joking. Looks good.",
    ],
  },
  {
    when: { sex: 'f', age: ['young', 'adult'] },
    lines: [
      "Nice jacket. Bit much, but nice.",
      "Someone made an effort today.",
      "Looking good. Don't let it go to your head.",
    ],
  },
  {
    when: { temper: 'hot' },
    lines: [
      "What are you looking at?",
      "Keep walking, pal.",
      "Move it.",
      "Out of the way, will you.",
    ],
  },
  {
    when: { job: ['preacher'] },
    lines: [
      "God sees you, brother. Even in that jacket.",
    ],
  },
  {
    when: { job: ['unhoused'] },
    lines: [
      "Spare a dollar for a fellow traveller?",
      "God bless you, rich man.",
    ],
  },
  {
    when: { job: 'busker' },
    lines: [
      "This one's for the guy in the jacket.",
    ],
  },
  {
    when: { job: 'influencer' },
    lines: [
      "Oh my god, you just walked through my shot. It's fine. It's fine.",
    ],
  },
  {
    when: { time: 'night' },
    lines: [
      "Late one, is it?",
      "Get home safe.",
      "Careful round here at night.",
      "Bit late to be wandering, isn't it?",
      "Night owl, are we?",
      "Don't go down the alley. Just a tip.",
    ],
  },
  {
    when: { time: 'morning' },
    lines: [
      "Morning! Early bird.",
      "Bright and early.",
      "Coffee hasn't kicked in yet, eh?",
    ],
  },
  {
    when: { weather: 'rain' },
    lines: [
      "You're soaked through, mate.",
      "No umbrella? Brave.",
      "You look like you went for a swim.",
      "Lovely weather for ducks.",
      "Get inside, you'll catch a cold.",
      "You're dripping on the pavement.",
      "Forgot your coat, did you?",
    ],
  },
  {
    when: { weather: 'fog' },
    lines: [
      "Can barely see you in this.",
      "Mind yourself in the fog.",
    ],
  },
  {
    when: { weather: 'clear' },
    lines: [
      "Get some sun while it lasts.",
      "Beautiful day, eh?",
    ],
  },
  {
    when: { minStars: 1 },
    lines: [
      "Hey, aren't you the guy they're looking for?",
      "Police were asking about someone like you.",
      "I'd keep moving if I were you.",
      "You look nervous, friend.",
      "Sirens are getting closer. Just saying.",
    ],
  },
  {
    when: { minStars: 3 },
    lines: [
      "Oh my god, it's him.",
      "Everyone, it's him! Run!",
      "Don't hurt anyone, please.",
      "I'm calling the police. I'm calling them right now.",
    ],
  },
];

/**
 * Passing remarks that only make sense in a situation the When filter cannot see (in a car, going fast,
 * hurt, carrying a fish, armed, soaked from a swim). The picker may add these sets to passerbyRemark
 * when the situation holds. Keyed by situation.
 */
export const PASSERBY_CONTEXT: Record<'inCar' | 'speeding' | 'hurt' | 'fish' | 'wet' | 'gunOut' | 'onBike', LineSet[]> = {
  inCar: [
    {
      lines: [
        "Nice car, man.",
        "Whose car is that, then?",
        "Love the motor.",
        "That thing's seen better days.",
        "Is that thing even road legal?",
        "Ooh, fancy wheels.",
        "Your exhaust's hanging off, mate.",
        "That car's louder than you are.",
        "Bit dented, isn't it?",
        "Bet that cost a fortune.",
        "Somebody's compensating.",
        "Is that your car or your dad's?",
      ],
    },
    {
      when: { age: 'young' },
      lines: ["Yo, sick ride!", "Bro, give us a lift!", "That car's hard, bro."],
    },
    {
      when: { age: 'old' },
      lines: ["They don't make them like that anymore. Thank goodness.", "Too much car for this street, son."],
    },
  ],
  speeding: [
    {
      lines: [
        "Slow down!",
        "There are kids round here!",
        "Where's the fire?",
        "Idiot!",
        "Maniac!",
        "It's a street, not a racetrack!",
        "You'll kill someone driving like that!",
        "Get a grip of that car!",
        "I've got your number plate!",
        "Somebody call the police!",
      ],
    },
    {
      when: { age: 'old' },
      lines: ["Slow down, you lunatic!", "I'm writing to the council about you!"],
    },
  ],
  hurt: [
    {
      lines: [
        "You're bleeding, mate. You know that?",
        "Are you alright? You look terrible.",
        "You need a hospital, friend.",
        "That looks bad. Get it seen to.",
        "Ouch. Who did that to you?",
        "You're limping. Want me to call someone?",
        "Sit down before you fall down.",
        "There's blood on your sleeve. Just so you know.",
      ],
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: ["Keep pressure on that. And get to Wend General.", "That needs stitches. I'm off duty, but that needs stitches."],
    },
  ],
  fish: [
    {
      lines: [
        "Nice fish!",
        "Did you catch that yourself?",
        "Smells like dinner.",
        "That's a whopper.",
        "You're walking round with a fish. Okay.",
        "The cats are going to follow you home.",
        "Good catch, mate.",
        "What's the bait?",
      ],
    },
    {
      when: { job: 'fisher' },
      lines: ["Not bad. I caught a bigger one yesterday.", "Pier or canal? Don't tell me. Canal."],
    },
  ],
  wet: [
    {
      lines: [
        "Did you fall in?",
        "Been swimming in your clothes?",
        "You're leaving puddles everywhere.",
        "You smell like the canal.",
        "Bit cold for a dip, isn't it?",
        "There's seaweed on your shoulder.",
      ],
    },
  ],
  gunOut: [
    {
      lines: [
        "Is that a real gun?",
        "Put that away!",
        "Oh my god, he's got a gun!",
        "Don't shoot, don't shoot!",
        "Easy with that thing.",
        "I'm not looking, I'm not looking.",
      ],
    },
  ],
  onBike: [
    {
      lines: [
        "Get off the pavement with that!",
        "Ring your bell next time!",
        "Nice bike.",
        "Helmet, mate. Wear a helmet.",
      ],
    },
  ],
};
