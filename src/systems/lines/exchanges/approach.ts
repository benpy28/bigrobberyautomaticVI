/**
 * Strangers who start talking to the player unprompted (approachYou), and the rare ones who
 * know he is wanted (approachYouWanted). All lines original to this game.
 */
import type { LineSet } from '../types';

export const APPROACH_YOU: LineSet[] = [
  {
    lines: [
      "Sorry, have you got the time?",
      "Excuse me, do you know what time it is? My phone died.",
      "Hey, sorry to bother you. Is the station this way?",
      "Excuse me, do you know if there's a cash machine round here?",
      "Have you got a light, by any chance?",
      "Sorry, mate, you wouldn't have a lighter?",
      "Don't suppose you've got any spare change? Even just for a coffee.",
      "Could you take a picture of us? Just press the big button.",
      "Hey, I know you from somewhere. Were you at Danny's party?",
      "Don't I know you? School, maybe? No? You've got one of those faces.",
      "You look lost. Can I help you find something?",
      "Sorry, do you live round here? Is there a decent place to eat?",
      "Excuse me, is this bus stop still in use? The timetable's all torn off.",
      "Hey, you dropped this. Oh, no, wait. That's mine. Sorry.",
      "Can I ask you something? Do you think it's going to rain?",
      "Sorry, which way's the water? I've been going in circles.",
      "Hi there. Have you got a minute for the local food bank?",
      "Excuse me, is the corner shop still open at this hour?",
      "Sorry, do you know where I can charge my phone?",
      "Hey, do you know a good mechanic round here? My car's making a noise.",
      "Hello. Would you sign my petition? It's about the potholes.",
      "Have you seen a small brown dog? Answers to Biscuit. Doesn't actually answer.",
      "Sorry, is this the way to the hospital? Wend General?",
      "You look like someone who knows the city. Where's the best view?",
      "Excuse me, I think your shoelace is undone. Oh. It's meant to be like that?",
      "Sorry, can I borrow your phone? Mine's dead and I need to call my sister.",
      "Hi. Can you watch my bag for one minute? I just need the bathroom.",
      "Have you got the time? I've got a feeling I'm late for something.",
      "Is there a pharmacy near here? I've got a headache the size of the bridge.",
      "Excuse me. Do you know if the metro's running tonight?",
      "Sorry, which way's north? My map's gone soggy.",
      "Hey, quick question. Does that bus go to Mission Flats?",
      "Do you know where the nearest bike rack is? I keep getting tickets.",
      "Sorry, can you read this sign for me? I've left my glasses at home.",
      "Hi, I'm doing a survey. Two minutes. Do you feel safe in this city?",
      "You haven't seen a guy in a red hat, have you? He owes me a sandwich.",
      "Excuse me, is it far to the beach on foot?",
      "Hey, any idea where the bank is? The proper one, with the big steps.",
      "Sorry, is that a queue or just people standing?",
      "Excuse me, do you know if the cable car's running today?",
      "Sorry, have you got a plaster? I've cut my finger on a lid.",
      "Hey, would you mind settling an argument? Is that a crow or a raven?",
      "Do you know if this road goes through, or is it a dead end?",
      "Hi, sorry, is there a toilet anywhere round here that doesn't need a code?",
      "Do you know if the diner round the corner is any good?",
      "Sorry, have you got a pen I could borrow? I need to write a number down.",
    ],
  },
  {
    when: { age: 'old' },
    lines: [
      "Young man, could you help me with this step? It's got steeper over the years.",
      "Excuse me, son. What day is it? I've lost track since my wife passed.",
      "You remind me of my nephew. He was always running somewhere too.",
      "Do you know, sixty years ago this street was all fruit stalls. Apples you could smell from the corner.",
      "Could you read me the bus number, dear? My eyes aren't what they were.",
      "Have you got a minute? I've been talking to the pigeons all morning and they're poor company.",
      "I used to drive a tram down this road, you know. Forty years. Never hit a soul. Nearly, once.",
      "Excuse me. Where's the post office gone? It was here last week. Or last year.",
      "You look like you've got strong arms. Help me with my shopping to the corner?",
      "Did you know there was a fish market right where that car park is? Best crab in the city.",
      "My grandson says I should talk to young people more. So. Hello. Lovely day.",
      "Is the doctor's still on the high street? They keep moving everything.",
      "I'll tell you a secret. The baker on the corner saves the good bread under the counter. Ask for it.",
      "Do you know how to make this phone louder? My daughter set it up and now I can't hear a thing.",
      "When I was your age I had a car like the ones they've got now. Only it worked.",
    ],
  },
  {
    when: { age: 'old', sex: 'f' },
    lines: [
      "Oh, you've got a kind face. Would you walk me across? The drivers round here are maniacs.",
      "You should wear a scarf, young man. That wind goes straight through you.",
      "Are you eating properly? You look thin. My son looks thin too. Nobody eats.",
    ],
  },
  {
    when: { age: 'old', sex: 'm' },
    lines: [
      "Did you serve? You've got the walk. I served. Long time ago now. Different world.",
      "Got a minute? I'll tell you how I met my wife. It involves a goat.",
      "Hey, young fella. Who's winning the league? I've stopped watching. Too much shouting.",
    ],
  },
  {
    when: { age: 'young' },
    lines: [
      "Yo, do you know where the skatepark is? The new one, not the broken one.",
      "Bro, can you film me doing this jump? Just hold it steady. Please.",
      "Sorry, have you got a charger? Any charger. I'm desperate.",
      "Hey, is there a party round here tonight? I heard there was a party.",
      "Hey man, you got a dollar? I'm a dollar short for the bus.",
      "Can I ask you a weird question? Do you think pineapple goes on pizza?",
      "Yo, I like your shoes. Where'd you get them?",
      "Hey, do you know if the bubble tea place is still open?",
      "Excuse me, are you famous? You look like someone off the internet.",
      "Hey, you want to be in my video? Just wave. That's it. Wave.",
      "Do you know where I can get a cheap haircut? Like, really cheap.",
    ],
  },
  {
    when: { sex: 'f' },
    lines: [
      "Sorry, can you help me? My heel's stuck in the grate.",
      "Excuse me, is anyone sitting here? I just need to rest my feet for a second.",
      "Hi, sorry, would you mind walking with me to the corner? There's a man over there giving me the creeps.",
      "Hey, that's a nice jacket. My boyfriend has the same one. Wears it to everything.",
    ],
  },
  {
    when: { sex: 'm' },
    lines: [
      "Alright, mate. You know anywhere that shows the match round here?",
      "Excuse me, pal. You know a decent barber in this area?",
      "Hey, buddy. Help me push my car? It's just down there. It's not heavy. Ish.",
    ],
  },
  {
    when: { job: 'tourist' },
    lines: [
      "Excuse me, sorry, my English. The cable car, where is it please?",
      "Please, a photo of us, with the bridge behind? Thank you so much!",
      "Is this the famous street from the postcards? It looked steeper in the picture.",
      "We are looking for the place with the sea lions. Is it far?",
      "Sorry, is this the real clock tower or the small one?",
      "Hello! Which is the best fish restaurant? The ones on the Wharf all say they are the best.",
      "Excuse me, can we walk to Palm Crest, or is it too far? We want to see the big houses.",
      "Is it safe here at night? Our hotel man said to be careful.",
    ],
  },
  {
    when: { job: 'preacher' },
    tier: 'good',
    lines: [
      "Brother, have you thought about where you're going? I don't mean this afternoon.",
      "The end is coming, friend. Not today. But soon. Have a leaflet.",
      "You carry a heavy load, I can see it. Put it down. Just for a minute.",
      "Every soul in this city is running from something. What are you running from?",
      "Bless you, brother. Whatever you've done, it isn't too late. Probably.",
      "Have you heard the good news? No? Well, there is some. Take a leaflet and find out.",
    ],
  },
  {
    when: { job: 'unhoused' },
    tier: 'good',
    lines: [
      "Got any change, friend? Anything helps. Even buttons. I'm collecting buttons.",
      "Spare a dollar? I'm not going to lie, it's for a sandwich and a can of something.",
      "Hey. You look like a good man. Good men have coins.",
      "I used to have a job like yours. Whatever yours is. Got a quarter?",
      "Don't worry, I'm not going to ask for money. Unless you've got some.",
      "God bless, brother. Even if you say no. Especially if you say yes.",
    ],
  },
  {
    when: { job: 'conspiracy' },
    tier: 'good',
    lines: [
      "Psst. You ever notice the pigeons only land on the government buildings? Think about it.",
      "They put something in the tap water. That's why everyone's so calm. Not you, though. You're awake.",
      "The helicopters aren't police. Look at the lights. Count them. Then tell me they're police.",
      "Do you know why the fog only comes in at night? Because they need it to. That's all I'll say.",
    ],
  },
  {
    when: { job: 'busker' },
    tier: 'good',
    lines: [
      "Any requests? I know three songs and one of them's really good.",
      "Hey, you look like a music lover. A dollar for a song? Two dollars and I'll stop.",
    ],
  },
  {
    when: { job: 'influencer' },
    tier: 'good',
    lines: [
      "Hi! Sorry! Could you be in the background of my video? Just walk past looking mysterious.",
      "Oh my god, your vibe is amazing. Can I tag you? What's your handle?",
    ],
  },
  {
    when: { job: 'artist' },
    tier: 'good',
    lines: [
      "Can I sketch you? Just stand there. Look moody. Yes, like that. Perfect.",
      "You've got an interesting face. I mean that as a compliment. Mostly.",
    ],
  },
  {
    when: { job: 'student' },
    lines: [
      "Hi, sorry, I'm doing a project. Can I ask you three questions about public transport?",
      "Do you know if the library's open late tonight? I have an essay and no hope.",
    ],
  },
  {
    when: { job: 'parent' },
    tier: 'good',
    lines: [
      "Sorry, have you seen a little boy in a dinosaur jumper? He was right here a second ago.",
      "Excuse me, is there a playground near here? This one is going to explode if he doesn't run around.",
    ],
  },
  {
    when: { job: 'jogger' },
    lines: [
      "Sorry, which way's the lake path? I've run in a circle twice.",
    ],
  },
  {
    when: { job: 'dogwalker' },
    tier: 'good',
    lines: [
      "Sorry, he just wants to say hello. He likes you. He likes everyone, he's useless.",
      "Can you hold this lead for a second? I need to pick something up. You know what.",
    ],
  },
  {
    when: { job: 'realtor' },
    lines: [
      "You're not looking to buy, by any chance? I've got a flat that's a steal. Small, but a steal.",
    ],
  },
  {
    when: { job: 'journalist' },
    lines: [
      "Hi, I'm with the local paper. Do you live round here? Can I ask what you think about the crime lately?",
    ],
  },
  {
    when: { job: 'skater' },
    lines: [
      "Bro, did you see that? I landed it. Tell me you saw that.",
    ],
  },
  {
    when: { job: 'fisher' },
    lines: [
      "You fish? You've got the hands for it. Pier's good on the turn of the tide.",
    ],
  },
  {
    when: { job: 'cabbie' },
    lines: [
      "Need a ride? Cheaper than the others. Cleaner too. Mostly.",
    ],
  },
  {
    when: { temper: 'hot' },
    lines: [
      "What are you looking at? Yeah, you. Got a problem?",
      "You been following me? Because it feels like you've been following me.",
    ],
  },
  {
    when: { warmth: 'warm' },
    lines: [
      "Hey, you look like you're having a rough day. For what it's worth, it gets better.",
      "Nice to see a friendly face round here. Well, a face, anyway.",
      "Hello! Sorry, I'm in a good mood. I just say hello to people when I'm in a good mood.",
      "You know what, you've got good energy. Keep it up.",
    ],
  },
  {
    when: { time: 'morning' },
    lines: [
      "Morning! Do you know if the bakery's open yet? I need bread before I need anything else.",
      "Sorry, is there a coffee place open round here this early? I'm barely human.",
    ],
  },
  {
    when: { time: 'night' },
    lines: [
      "Hey, are you heading towards the station? Mind if I walk with you? It's a bit dark.",
      "Have you got a cigarette? I quit, but it's late and I've given up on quitting.",
      "Do you know where I can get food at this hour? Anything. A potato. Anything.",
      "Sorry, which way's home? I mean my home. You don't know. Never mind. Ignore me.",
      "Hey. Psst. You want to buy a watch? Real gold. Real as anything at this time of night.",
      "Need anything? I've got phones, I've got speakers, I've got a very nice coat. No questions.",
      "You look like you need a drink. There's a bar down there that never asks how old you are.",
    ],
  },
  {
    when: { weather: 'rain' },
    lines: [
      "Want to share my umbrella? Come on, you're getting soaked.",
      "Do you know if the bus shelter's got a roof? Last one I tried was just a frame.",
      "Sorry, is there anywhere dry round here? A doorway, anything.",
    ],
  },
  {
    when: { weather: 'fog' },
    lines: [
      "Sorry, is that the water or the road? I genuinely can't tell in this fog.",
    ],
  },
  {
    when: { district: 'lantern' },
    lines: [
      "Firecrackers? Very cheap. Very loud. Don't tell the police where you got them.",
      "You hungry? My aunt's place round the corner. Best dumplings in the Row. I'm not paid to say that.",
    ],
  },
  {
    when: { district: 'harbor' },
    lines: [
      "You looking for work? They need hands at the yard. Cash, every Friday, no questions.",
      "Hey. You need a car? Not a new one. A car. Talk to me.",
    ],
  },
  {
    when: { district: 'palmcrest' },
    lines: [
      "Excuse me, are you with the security company? No? Then may I ask what you're doing on this road?",
      "Are you lost? This is a private road. Well, not technically. But it feels private.",
    ],
  },
  {
    when: { district: 'strip' },
    lines: [
      "Boat trip, sir? Round the bay, see the seals. Half price, just for you.",
      "Want your name on a grain of rice? Five dollars. Beautiful gift.",
    ],
  },
  {
    when: { district: 'downtown' },
    lines: [
      "Sorry, do you know which of these towers is number forty? They all look the same.",
    ],
  },
  {
    when: { district: 'canals' },
    lines: [
      "Is that your bike? No? Shame, I was going to complain about where it's parked.",
    ],
  },
  {
    when: { district: 'westgate' },
    lines: [
      "Pardon me, is the clock tower open to visitors? I've heard you can climb it.",
    ],
  },
  {
    when: { district: 'coral' },
    lines: [
      "Hey, you want to buy some tamales? My mum made them. Hot, real good.",
    ],
  },
];

export const APPROACH_YOU_WANTED: LineSet[] = [
  {
    when: { minStars: 1 },
    lines: [
      "Hey. Heads up. There's a cop car round the corner. Just saying.",
      "Psst. If I were you I wouldn't go down that street. Blue lights.",
      "You're the guy, right? Don't worry. I didn't see you. I'm not here.",
      "I won't say anything. Promise. Just don't come any closer.",
      "Oh. Oh, it's you. Sorry. I didn't mean to stop you. Go. Go on.",
      "I saw the cops looking for someone like you. Better change that top.",
      "They're asking questions in the shop. Thought you should know.",
      "Hey, mister. The police were here five minutes ago. Asked about a man. Your height.",
      "I don't want any trouble. I was just going to ask the time. Forget it.",
      "Whatever you did, the patrol cars are going round in circles. Keep off the avenue.",
      "You look like you need a place to lie low. I don't have one. But you look like it.",
      "Twenty bucks and I never saw you. Fifty and I'll say you went the other way.",
      "I know who you are. My lips are sealed. For a price. A small price.",
      "Hey, that was you on the news, wasn't it? Respect. Don't hurt anyone.",
      "Sorry, I thought you were someone else. You're not. Okay. Bye.",
      "Wait, aren't you. No. Never mind. I've got a terrible memory.",
      "You might want to stay off the main roads. Just a friendly tip.",
      "The cops just stopped my cousin and asked about a guy. I think they meant you.",
      "Keep your head down. There's a camera on that corner and it works.",
      "My brother would love to meet you. He's got posters. Okay, newspaper cuttings.",
    ],
  },
  {
    when: { minStars: 1, age: 'young' },
    lines: [
      "Bro, are you the guy? That is so sick. Can I get a selfie? No? That's fair.",
      "Yo, that chase earlier was you? My whole group chat is going crazy.",
      "Is it true you jumped a police car? People are saying you jumped a police car.",
      "Bro, hide in the skatepark. Cops never go in there. Too many ramps.",
    ],
  },
  {
    when: { minStars: 1, age: 'old' },
    lines: [
      "I know what you're up to, young man. I won't tell. But I'm very disappointed in you.",
      "My husband was a bit like you. Always in trouble. Go on, get out of the street, they're coming.",
      "In my day, you'd have been in a film. Now you're on the news. Go on, shoo.",
    ],
  },
  {
    when: { minStars: 1, temper: 'calm' },
    lines: [
      "I'm not going to call anyone. I just wanted to say whatever it is, it's not worth dying for.",
      "Whatever happened, maybe go home and sleep on it. Things look different in the morning.",
      "Look, I don't know what you did. But you can still walk into a station and end this.",
    ],
  },
  {
    when: { minStars: 1, job: ['unhoused', 'conspiracy'] },
    lines: [
      "They're after you too? Welcome to the club. The club is very cold.",
      "Go under the bridge. They never look under the bridge. I've lived there two years.",
      "Don't trust the pigeons. They report to someone. Not sure who. But someone.",
    ],
  },
  {
    when: { minStars: 1, job: 'journalist' },
    lines: [
      "You're him, aren't you? Give me one quote. Just one. Anonymous. I'll make you sound reasonable.",
    ],
  },
  {
    when: { minStars: 1, district: ['harbor', 'coral'] },
    lines: [
      "Round here we don't talk to police. You're alright. Keep moving though.",
      "Need a garage to stash that car? I know a man. The man knows another man.",
    ],
  },
  {
    when: { minStars: 2 },
    lines: [
      "Oh god, it's you. I didn't see anything. I swear I'm just buying milk.",
      "Please, I've got kids. I'm walking away now. I'm walking away.",
      "They've got roadblocks going up, mate. Go on foot if you're smart.",
      "There's a back way through the alley. Go left at the bins. You didn't hear it from me.",
      "I won't scream. Okay? I won't scream. Just keep going.",
      "Hey. Hey. The metro. Go underground. They can't see you down there.",
    ],
  },
  {
    when: { minStars: 3 },
    lines: [
      "Oh no. It's actually you. I said hello before I knew. I take it back. I take it all back.",
      "Mister, the helicopter's two streets over. Stay under the trees.",
      "Don't hurt me. I only came over because I thought you were my friend Dave.",
      "You're crazy, you know that? The whole city's out looking for you. Get inside somewhere.",
      "If they ask, you went towards the water. I'll tell them that. Now go the other way.",
      "Is this a robbery? Please say it's not a robbery. I've only got bus money.",
      "I've seen you on every screen in the bar. You're braver than me. Or dumber.",
      "There are police on the roofs, I swear. Look up before you run.",
      "Get off the street. Seriously. They've got the whole block.",
      "You need to change your clothes. They're describing that exact jacket on the radio.",
    ],
  },
  {
    when: { minStars: 3, sex: 'f' },
    lines: [
      "Oh my god. Don't come near me. I'm sorry I waved. I thought you were someone else.",
      "My husband's a policeman. I'm not going to tell him. Just please don't come to our street.",
    ],
  },
  {
    when: { minStars: 3, sex: 'm', temper: 'hot' },
    lines: [
      "You've got some nerve walking round here. They'll get you. They always do.",
      "Whatever you did, I hope it was worth it. Because they're going to make you pay.",
    ],
  },
  {
    when: { minStars: 5 },
    lines: [
      "There are soldiers on the avenue. Soldiers. For you. What did you do?",
      "You need to disappear, man. Not hide. Disappear. Leave the city.",
      "I've lived here forty years and I've never seen tanks on the street. Was that you?",
      "Every cop in the city is two minutes away. Why are you still standing here?",
      "My son's in the army. If he's out there because of you, I hope you're happy.",
      "They've shut the bridges, they've shut the metro. Where are you even going to go?",
      "I'm not even scared anymore. I'm just impressed. Run.",
    ],
  },
];
