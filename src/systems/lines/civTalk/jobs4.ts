/** Chat and comebacks: banker, doctor, cabbie, bartender, realtor, plumber, gardener, cleaner, journalist. */
import { J, type JobLines } from './util';

export const JOBS4: JobLines = {
  smalltalk: [
    // ---- banker ----
    J('banker', `
      The markets opened down this morning. I've had three coffees and a small existential crisis.
      I move millions a day and I still check the price of sandwiches.
      My office has a view of the bay. I see it on the way to the lift and on the way out. That's it.
      Every bank in the Financial District has the same marble floor. I've slipped on all of them.
      People think we're all rich. Some of us are. The rest of us are just well dressed and tired.
      I've got two phones. One for work, one for work they don't know about.
      The bank job on the news? Our whole floor had a meeting about it. Then we had lunch.
      Never keep all your cash on you in this city. Put it in an account. Even under the mattress is better.
      I can explain interest rates in three sentences. Nobody ever lets me get past the first.
      Bonus season is the only time the whole floor smiles at once.
      I've been on a call with three continents since five this morning. Two of them are asleep now.
      The vault downstairs is bigger than my flat. It's also tidier.
      I watch the numbers go up and down all day. Some days I forget they're people's money.
      Young people want to get rich quick. I tell them get rich boring. It works better.
      There's a trader on my floor who wears the same lucky socks every Monday. They're not lucky. They smell.
      My grandad kept his savings in a biscuit tin. Honestly, his returns were better than some of our funds.
      The cash machines in the corner shops are the busiest in town. Saturday nights, especially.
      We had an armoured van delivery go wrong last year. Nobody hurt. Lots of paperwork.
      If I ever retire, I'm moving to a canal house and never looking at a screen again.
      The bank has a dress code. Grey or navy. I wore a brown tie once. People still mention it.
      I'm in the office by six and out by eight. In the evening. That's a good day.
      Somebody spilled a coffee on a trading terminal last week. Lost money for nine minutes. Longest nine minutes ever.
      My job is mostly saying no politely to people who want to borrow money.
      Money's just trust with numbers on it. When the trust goes, so do the numbers.
      I'll tell you what everyone should do with their money. Spend a little less than you earn. That's it. That's the secret.
    `),
    J('banker', `
      Analyst, first year. I've slept in the office so often the cleaners leave me a blanket.
      I'm twenty-four and I've got a pension plan. My friends think I'm a grandad.
      I wanted to be a pilot. Ended up crunching numbers about airlines instead.
    `, { age: 'young' }),
    J('banker', `
      I've seen three crashes and two booms. The booms were scarier.
      I started as a cashier at a high street branch. Forty years later, I'm on the top floor. The view's not better.
      My kids think I'm boring. I paid for their university. Boring paid for that.
    `, { age: ['adult', 'old'] }),
    J('banker', `
      I'm the only woman on the trading desk. The men still apologise when they swear. Then they keep swearing.
      I negotiate deals for a living and I still can't get my kids to eat broccoli.
    `, { sex: 'f' }),
    J('banker', `
      Expensive watch, cheap lunch. That's the banker's code.
      My wife says I talk in percentages. I say that's a hundred percent untrue.
    `, { sex: 'm' }),

    // ---- doctor ----
    J('doctor', `
      Thirty patients this morning and every single one had looked up their symptoms online first.
      Eat vegetables, sleep, walk. I could put myself out of a job if anyone listened.
      I've delivered bad news in corridors, car parks and once in a lift. You never get used to it.
      The doctors' mess at Wend General has a toaster older than most of the interns.
      People ask me about their moles at weddings. At weddings.
      If you're ever in an accident, don't move until someone checks your neck. Please.
      My handwriting really is that bad. It's not a cliché, it's a condition.
      I'm on call this weekend. My phone is a bomb waiting to go off.
      Every winter it's the flu. Every summer it's sunburn and scooters.
      Half the people in my waiting room need a friend more than a doctor.
      I've got a cold. Yes, doctors get colds. We just complain more professionally.
      The emergency department on a Saturday night is a circus with a pharmacy.
      I tell everyone the same thing. Stop smoking. They nod. They light up in the car park.
      I washed my hands twelve times on my way out. Habit. My skin's like paper.
      Someone came in with a fishhook in his thumb. He'd tried to get it out with pliers. Don't do that.
      Running people over and falling off bikes keep the trauma team busy in this city.
      I spent six years at medical school and the hardest bit is still finding a parking space.
      Every doctor has one case they think about at night. Mine's from eleven years ago.
      The nurses run the hospital. We just sign the forms they tell us to sign.
      If someone's been hit by a car, call an ambulance and stay with them. They come fast.
      I nap in the on-call room on a bed that's harder than the floor.
      People lie to their doctor about how much they drink. I take what they say and double it.
      I've got thirty seconds between patients. I use it to eat a biscuit. Exactly one biscuit.
      Most cures are boring. Water, rest, time. People want a pill. I give them a leaflet.
      I could tell you about my day, but you'd need a strong stomach and a long lunch.
    `),
    J('doctor', `
      I'm a junior doctor. That means I do everything and get blamed for the rest.
      My student loan is the size of a house. I'm thirty and still renting a room.
      I did a forty-hour weekend shift. I'm not sure what day it is. Is it Thursday?
    `, { age: 'young' }),
    J('doctor', `
      I've been a doctor for thirty years. Now my old patients' kids come to me. Then their kids.
      I'm a consultant. My job is mostly teaching young doctors not to panic.
      I remember when we wrote everything on paper. Now I type it all twice. Progress.
    `, { age: ['adult', 'old'] }),
    J('doctor', `
      Patients still ask when the doctor's coming in. I'm standing right in front of them.
      I run the children's ward. My scrubs have dinosaurs on them. The dinosaurs are mandatory.
    `, { sex: 'f' }),
    J('doctor', `
      My kids think I'm a superhero. My wife thinks I'm never home. They're both right.
      I'm a surgeon. Steady hands at work. Spill my soup at home every night.
    `, { sex: 'm' }),
    J('doctor', `
      Off duty and out for a walk. If you collapse in front of me, I'll help. Please don't.
      I'm just off a night shift. If I start diagnosing you, ignore me.
    `, { time: ['morning', 'night'] }),

    // ---- cabbie ----
    J('cabbie', `
      Thirty years driving this city. I know every pothole by name and most of the drunks by first name.
      You want the quick way or the scenic way? The scenic way is the same, it just costs more.
      Avenues are fast till rush hour. Then they're car parks with traffic lights.
      The roundabouts throw people. You give way to whoever's already going round. That's all it is.
      Late night fares are the best and the worst. Big tips, big messes.
      A man once got in and said follow that car. I said which one. He didn't know either.
      Don't take the Parade at five. You'll be on it till six.
      I've had a bride, a goat and a man with a cello in this cab. Not at the same time.
      My back seat has heard more confessions than a priest.
      People fall asleep in the back all the time. I wake them up at the right place. Mostly.
      The fog makes the bridges vanish. You drive by memory down there.
      Cyclists, buses, delivery bikes and pigeons. And that's just the first block.
      Every driver in this city thinks they're the only one in a hurry.
      I've got a sandwich wrapped in foil on the dash. It's been there since Monday. It's for emergencies.
      The meter starts ticking before you shut the door. That's the law of taxis.
      The radio in my cab has been stuck on the same station for three years. I know all the adverts.
      Business people never talk. Tourists never stop talking. Nurses fall asleep.
      I drove a famous singer once. Lovely woman. Tipped in concert tickets I never used.
      Police cars come out from the stations. I see them pulling out all the time. Then they're everywhere.
      Rainy days, everyone wants a cab. Sunny days, everyone walks and I sit at the rank.
      I do twelve hours a day. Sit, drive, sit. My doctor says walk more. I say pay my fares then.
      The canal ring is murder in a car. One-way lanes and bikes everywhere. I avoid it.
      Tip for you: never park on the street in Palm Crest. The tow trucks circle like sharks.
      I've seen the city at every hour. Four in the morning is the most honest it gets.
      You learn people by how they close a door. Slam means trouble. Gentle means a good tip.
    `),
    J('cabbie', `
      I drive nights to pay for college. The passengers are my sociology course.
      My dad drove this cab before me. I put in a phone charger. He thinks I've gone soft.
    `, { age: 'young' }),
    J('cabbie', `
      When I started, you needed to know the city by heart. Now everybody's got a map on their phone and they argue with me.
      Forty years at the wheel. My left knee only works on the clutch now.
      I'll retire when the cab does. We're both making funny noises.
    `, { age: ['adult', 'old'] }),
    J('cabbie', `
      Women passengers like a woman driver at night. I get a lot of thank yous.
      Men ask if I need help finding the way. In my own city. In my own cab.
    `, { sex: 'f' }),
    J('cabbie', `
      Night shift. The bars empty at two and the whole city wants a ride home at once.
      I'll take anybody but the ones eating kebabs. The smell stays for a week.
    `, { time: 'night' }),
    J('cabbie', `
      Rain like this and I'm turning people away. Money falling from the sky.
      Wet roads and nobody can see. I go slow. People complain. People live.
    `, { weather: 'rain' }),

    // ---- bartender ----
    J('bartender', `
      I've poured four hundred drinks tonight and heard four hundred stories. Three of them were true.
      People tell bartenders everything. I know more secrets than the police.
      Last orders at closing and everyone suddenly wants to talk about their divorce.
      The jukebox in my bar has three good songs and someone always picks the fourth.
      I can make a drink in eleven seconds and a mess in ten.
      Somebody tried to pay me with a lottery scratcher last night. It was a loser. Twice over.
      Never order a complicated cocktail when the bar is three deep. Everyone will hate you.
      Tuesday nights are the best. Regulars only, quiet music, nobody falling off a stool.
      A good bartender knows when to talk and when to just slide the bowl of peanuts over.
      I've seen first dates, last dates and one proposal on a beer mat.
      People leave things behind. Phones, coats, a single shoe. Last week a whole guitar.
      I break up a fight about once a month. Usually it's about football or a parking space.
      You can tell how a night's going by the sound of the room. Ours is a hum right now. Good hum.
      The secret to a good drink is cold glass and an honest pour.
      I water the plants with leftover soda water. They've never been healthier.
      My feet stop hurting about two hours after I get home. Then I'm asleep.
      Some people tip in coins, some in compliments, and some in advice. Coins are best.
      The club on the strip pays better, but the bass gives me headaches.
      Every bar has a ghost story. Ours is about a man who sits in the corner and never orders. Never seen him. Everyone has.
      Closing time is the most beautiful sound in the world. Chairs up, lights on, music off.
      I've got a regular who orders the same thing for thirty years. His wife orders it for him now.
      Bar snacks are free for a reason. They make you thirsty. Business.
      People think we're drunk all the time. I drink water and ginger tea. Somebody has to be sober.
      I keep a cricket bat under the bar. Never used it. It's a great conversation starter.
      Everyone's a philosopher after their third drink. I nod at all of them.
    `),
    J('bartender', `
      I'm saving up to travel. This bar's been paying for my trip for four years now.
      My regulars are mostly forty-year-old men who treat me like a daughter. They tip well though.
      Nights out for my mates are my work. I've forgotten what a weekend is.
    `, { age: 'young' }),
    J('bartender', `
      I've run this bar for twenty years. I've seen people meet here, marry, and come back divorced.
      Back in the day bars were smoky and loud. Now it's all candles and craft gin. I miss the noise.
    `, { age: ['adult', 'old'] }),
    J('bartender', `
      Guys think a smile from the bartender means something. It means tip me.
      I've learned to say no to free drinks in nine different ways. I've got a tenth for emergencies.
    `, { sex: 'f' }),
    J('bartender', `
      Big guy behind the bar means fewer fights. That's how I got the job. I'm a pussycat really.
      My beard has seen things. Mostly spilled beer.
    `, { sex: 'm' }),
    J('bartender', `
      Bar's dead till ten. Then everyone shows up at once like a flock of gulls.
      I'm heading in for the late shift. Wish me luck and comfortable shoes.
    `, { time: ['evening', 'night'] }),

    // ---- realtor ----
    J('realtor', `
      I've got a two-bedroom in Canal Ring with a lovely view of a wall. Interested?
      Cosy means small. Characterful means broken. Up and coming means bring a torch.
      Prices in Palm Crest have gone up again. I sold a garage last week for more than my first house.
      Everyone wants a garden, a view, parking and a quiet street. Pick two.
      I've shown the same flat nine times this week. The tenth person always buys it.
      Open house on Saturday. I'll bake bread in the oven so it smells like a home.
      A lot of homes in this city come with a garage space or three. You pay for every one.
      You can sleep in your own place, keep your things in a stash. Beats a hostel.
      Never buy a flat by the docks without hearing the cranes at night first.
      I sold a houseboat to a man who gets seasick. He says it's worth it.
      Everybody wants a view of the lake. Nobody wants the mosquitoes.
      I drive four viewings a day. My car is my office. It's full of keys and doughnuts.
      My phone has two thousand contacts. Six are friends.
      This market moves so fast you have to make an offer while you're still in the hallway.
      I tell people location, location, location. Then they buy whatever's cheapest.
      I once sold a flat to someone who never went inside. Just stood at the window and said yes.
      Old houses in Westgate have damp, character and ghosts. In that order.
      My sign is on half the lampposts in this district. My face too. Sorry about that.
      Nobody reads the survey. Then they call me at midnight about the roof.
      A good kitchen sells a house. A bad smell kills it. I carry air freshener in my bag.
      The Heights are steep but the views pay for themselves. Every time someone visits, you win.
      I always tell buyers to come back at night. A street's a different place after dark.
      People cry at viewings sometimes. Happy tears, mostly. Sometimes it's the price.
      Commission is a beautiful word. My favourite word.
      If you ever want a place, I can find you something. As long as you're not fussy. And rich.
    `),
    J('realtor', `
      I'm new in the business. I've sold two flats and kept every single key by accident.
      My suits are all from the same sale. My business cards cost more than my lunch.
    `, { age: 'young' }),
    J('realtor', `
      Twenty-five years selling houses. I've sold some of them three times.
      I remember when you could buy a terrace in Westgate for what a parking space costs now.
    `, { age: ['adult', 'old'] }),
    J('realtor', `
      My face is on bus stops all over the district. My mother collects the posters.
      I do all my viewings in heels. Spiral staircases in Canal Ring are my enemy.
    `, { sex: 'f' }),
    J('realtor', `
      My suit is shinier than it should be. Clients trust shiny. I've tested it.
      I've got a smile I use only for sellers. It's very convincing. It's not my real smile.
    `, { sex: 'm' }),

    // ---- plumber ----
    J('plumber', `
      Everyone calls me in a panic and then says it's probably nothing. It's never nothing.
      Don't put grease down the sink. I'm begging you. I'm begging the city.
      You'd be amazed what people flush. I found a set of false teeth last week. Still smiling.
      Canal houses have pipes older than the city council. Some of them are made of hope.
      Emergency rate after six. That's not greed, that's my dinner going cold.
      Every leak starts small. Then it's a ceiling on someone's sofa.
      I've got a van full of fittings and I still never have the one I need.
      Clients love to watch. Stand right behind me, asking questions. I don't mind. It's like a little audience.
      The secret to plumbing is water goes down. Everything else is details.
      I fixed a sink in a mansion in Palm Crest. Gold taps. Gold. Still blocked with hair.
      Rain gets in everywhere this time of year. Basements, cellars, under the stairs.
      My knees have knelt on more bathroom floors than a priest has on church ones.
      A dripping tap wastes a bathtub of water a week. Fix it. Or call me.
      I've been under so many sinks I can tell you what everyone in this street uses for shampoo.
      Old buildings in Westgate have lead pipes still. Don't drink from the taps there. Joking. Mostly.
      People think plumbers are rich. Some are. I've got three kids and a van that eats money.
      The worst job I ever did was a restaurant drain on a Friday. I don't eat noodles anymore.
      A good plumber listens to the pipes. They tap, they knock, they hum. They're telling you things.
      I keep a towel on the dashboard. And one on the seat. And one on me.
      Nobody thinks about plumbing till it breaks. Then I'm the most important person in their life.
      I unblocked a drain and found a wedding ring. The woman cried. I almost did.
      Hot water heaters always break in winter. Always. They wait for the cold.
      If you ever smell gas, get out and phone it in. Don't flick a switch. Not even the light.
      Plumbing's honest work. Dirty, but honest.
      Your drain's gurgling, isn't it? I can see it in your face.
    `),
    J('plumber', `
      Apprentice plumber. I carry the tools and get told off for touching them.
      My dad's a plumber, his dad was a plumber. I wanted to be a footballer. Pipes won.
    `, { age: 'young' }),
    J('plumber', `
      I've been doing this thirty years. My hands are all calluses and my van's all rust.
      My son does the bending now. I do the talking and the invoicing.
    `, { age: ['adult', 'old'] }),
    J('plumber', `
      Women customers love a woman plumber. They don't have to tidy up first, they say.
      People open the door and ask when the plumber's coming. She's here. With a wrench.
    `, { sex: 'f' }),
    J('plumber', `
      Rain like this, my phone doesn't stop. Every cellar in the city's filling up.
      Wet weather is good for business and bad for my socks.
    `, { weather: 'rain' }),

    // ---- gardener ----
    J('gardener', `
      The hedges in Palm Crest have to be cut to the centimetre. The owners measure them. With rulers.
      Roses are drama queens. Too much sun, too little sun. Feed me, don't feed me.
      I spend my day talking to plants. They listen better than most people.
      The fog's good for ferns and terrible for tomatoes.
      Snails are the enemy. I've lost a whole row of lettuce in one night. Bandits.
      Mirror Lake's islands have the oldest trees in the city. Some of them were here before the streets.
      I've got soil under my nails I've been carrying since spring.
      People with big gardens never go in them. People with tiny balconies grow a jungle.
      A good compost heap is a beautiful thing. Warm, alive and full of worms.
      The park in Founders is lovely in spring. I plant the bulbs in October and wait like a kid.
      Someone drove through a hedge I trimmed last week. Right through the middle. It'll grow back. I won't forgive.
      Lawns are boring. Plant something that bees like.
      My back is shaped like a trowel. My knees are shaped like gravel.
      I water the gardens of the rich and my own little plot on the roof. Mine's prettier.
      You can tell a lot about a person by their front garden. Weeds tell the truth.
      Pruning's like a haircut. Do it right and nobody notices. Do it wrong and everyone does.
      Bulbs in autumn, seeds in spring, weeds all year.
      The palms on the coast road are tougher than they look. Wind, salt, tourists. They take it all.
      I found a wallet in a hedge once. Handed it in. Must've been someone's bad night.
      Squirrels plant more trees than I do. They just forget where they put the nuts.
      Rain's my best friend. Saves me watering. Mud's my worst enemy.
      There's a fig tree by the canal that fruits every year and nobody picks it but me.
      Ivy will take over a house in ten years if you let it. Most people let it.
      My clients want a garden that looks wild but tidy. That's a lot of work to look like no work.
      A tree takes fifty years to grow and five minutes to cut down. Think about that.
    `),
    J('gardener', `
      I'm doing horticulture at college. I know the Latin names of things and not much else yet.
      My friends think gardening's for old people. They also all have dead houseplants.
    `, { age: 'young' }),
    J('gardener', `
      Forty years with my hands in the dirt. Best medicine there is.
      I've been planting the same parks since they opened. Some of those trees are like my kids.
    `, { age: ['adult', 'old'] }),
    J('gardener', `
      The villa owners want a gardener who'll stay out of sight. I'm very good at hedges, and at hiding behind them.
      I grow flowers for my wife every week. She's allergic. She keeps them anyway.
    `, { sex: 'm' }),
    J('gardener', `
      People assume I'm the lady of the house walking her garden. Then they see the wheelbarrow.
      My allotment neighbours are all retired men who give me advice I didn't ask for. They're usually right.
    `, { sex: 'f' }),

    // ---- cleaner ----
    J('cleaner', `
      I clean offices at night. Empty buildings, a radio and a mop. It's peaceful.
      You can tell everything about a person from their desk. Most people are monsters.
      I've cleaned the same tower for eleven years. Nobody's ever said my name.
      Someone leaves a thank you note on their desk for me every Friday. I keep them all.
      The bathrooms on the ninth floor. I won't describe them. You don't want to know.
      Vacuum cleaners are louder at three in the morning. Everything is.
      I find money all the time under desks. Coins mostly. A ring once. I hand it all in.
      People leave whole meals in the bin. I've seen steak dinners thrown away. Steak.
      Hotel rooms are the worst. People leave everything. Hair, food, feelings.
      I've got a back like an old door. Creaks every time I bend.
      Bleach is my perfume. My family says I smell like a swimming pool.
      I know all the security guards in the Financial District. We nod at each other at four in the morning.
      The bankers leave their shredding piled up like snow. Some of it isn't even shredded.
      Clean a window and the pigeons sit on the ledge and mess it right up again.
      Cleaning is invisible work. When it's done, nobody notices. When it's not, everybody does.
      I listen to audiobooks while I work. I've read four hundred books with a mop in my hand.
      I clean a hospital in the mornings and offices at night. In between I sleep on the bus.
      You'd be amazed what people hide in their drawers at work. I don't look. Much.
      A good cleaner never moves anything. Just cleans around it.
      Sometimes I sit in the boss's chair for one minute. Just to see the view. Then I polish it.
      Carpet stains are like fingerprints. Every office has its own.
      I have keys to forty offices. Nobody thinks twice about the cleaner.
      I clean for three families in Palm Crest. Their houses are bigger than my whole block.
      Whoever invented the microwave never had to clean one after an office party.
      I'm done by six. I see the sunrise from the bus every day. That's my reward.
    `),
    J('cleaner', `
      I'm cleaning to pay for my nursing course. It's good practice. Sick is sick.
      My mum cleaned these buildings before me. Now I do. She says the bathrooms were worse back then.
    `, { age: 'young' }),
    J('cleaner', `
      Thirty years I've been cleaning. I've cleaned for three mayors. None of them said hello.
      My knees are done but my pension isn't ready yet. So I keep mopping.
    `, { age: ['adult', 'old'] }),
    J('cleaner', `
      The men in the offices think I'm invisible. I hear all their phone calls. Every one.
      I've got a system. Top to bottom, left to right. Thirty years, never changed it.
    `, { sex: 'f' }),
    J('cleaner', `
      People are surprised to see a man cleaning. Like dirt only bothers women. Come on.
      I do the windows on the tall buildings. Sixty floors up on a rope. Best view in town.
    `, { sex: 'm' }),
    J('cleaner', `
      On my way to the night shift. The whole city's going home and I'm just getting started.
      Office is empty by now. My favourite time. Me, the hoover and the city lights.
    `, { time: ['evening', 'night'] }),

    // ---- journalist ----
    J('journalist', `
      Deadline in two hours and my story's still a pile of notes and a headline I hate.
      The bank job's all anyone wants to read about. I've written it three times now from three angles.
      I can't tell you my sources. I can tell you they drink a lot of coffee.
      Police press officers say no comment the way other people say good morning.
      I've been doorstepping a councillor for three days. His dog likes me now. He doesn't.
      Everyone wants the news to be free and nobody wants to pay me.
      I've written about this city's crime for ten years. It never gets less strange.
      The best stories come from people nobody else talks to. Cleaners, cabbies, the woman at the bus stop.
      Headlines are written by editors. I just write the bit under it that nobody reads.
      You get a nose for a story. Mine's been twitching about the docks for months.
      Somebody leaked me a document last week. In a pizza box. Still warm.
      I've been threatened with lawyers four times this year. That's how I know I'm doing it right.
      I was at the scene of the car fire yesterday. The fire brigade got there fast. Very fast.
      The police chases make good pictures but terrible stories. Nobody ever knows how they end.
      If anybody's got a scoop, I'm all ears and a notebook.
      The news feed on everyone's phone is mostly us. We're always behind it.
      Readers comment on everything. My spelling. My hair. My parents.
      I keep three notebooks. One for stories, one for sources, one for shopping lists.
      Never trust a press release. Read it backwards, it makes more sense.
      I covered a council meeting for six hours about bins. Bins. It made the front page.
      Real journalism is shoe leather and patience. Mostly patience. And wet shoes.
      I can type eighty words a minute and think about forty.
      My editor wants it shorter. My source wants it longer. The reader wants it funnier.
      There's always a story. You just have to stand somewhere long enough.
      You'd be surprised who reads the local news. Everybody says they don't. Everybody does.
    `),
    J('journalist', `
      I'm an intern at the paper. I fetch coffee and occasionally a quote.
      My first byline went up last week. My mum bought twelve copies. Online. That's not how it works.
    `, { age: 'young' }),
    J('journalist', `
      I remember when newsrooms had typewriters and ashtrays. Now everyone's on their phone. Even the ashtrays.
      Thirty years reporting and I still get nervous calling a stranger.
    `, { age: ['adult', 'old'] }),
    J('journalist', `
      I've been called sweetheart by every police chief this city's had. I've also put two of them in the paper.
      I do crime and courts. People think it's dark. It is. But someone has to sit in the gallery.
    `, { sex: 'f' }),
    J('journalist', `
      I've got a press badge, a battered notebook and a coat with eight pockets. Old school.
      My wife reads my stories and fixes the grammar. She's the real editor.
    `, { sex: 'm' }),
  ],

  retort: [
    J('banker', `
      I make more in an hour than you'll make this week.
      That's a low-yield insult.
      Interesting. Did you borrow that line?
      I've been shouted at by shareholders. You're adorable.
      Your credit rating must be terrible.
      I'll invest my time elsewhere.
      Sorry, I don't deal in small change.
      That's a bad return on your breath.
      I'd short you, but you're already at the bottom.
      My assistant handles complaints. She ignores them.
      I've lost millions before lunch. You don't scare me.
      You're overdrawn, friend. In every way.
      Charming. Absolutely no interest.
      I'll put that through compliance.
      Your personality's in the red.
    `),
    J('doctor', `
      I've had patients with better bedside manners than you.
      I can prescribe something for that mouth.
      You're displaying classic signs of being an idiot.
      Take two aspirin and go away.
      I've cut people open. I'm not impressed.
      That sounds like a chronic condition.
      Have you had your head examined? I'd recommend it.
      I'd refer you, but nobody would take you.
      I've seen tumours with more charm.
      That's not an insult, that's a symptom.
      Your blood pressure must be through the roof. Calm down.
      My diagnosis? Terminal rudeness.
      I took an oath to do no harm. It's being tested.
      Next, please.
      I've worked forty hours straight. You're the least of my problems.
    `),
    J('cabbie', `
      I've had drunks in my back seat say worse.
      You want a ride? No? Good. You couldn't afford it.
      I've been cut up by better drivers than you.
      Meter's running, pal. Keep talking.
      I'd drop you at the dump if you got in my cab.
      I've heard it all in thirty years. You're nothing new.
      Get out. Oh wait, you're not in. Even better.
      You'd make a terrible passenger.
      I know every road in this city, and none of them lead to you being right.
      Wave down someone else.
      You've got the manners of a bus lane.
      I'll take the long way round you.
      I've driven worse than you home at three in the morning.
      You're a speed bump, mate.
      Fare's free. Get lost.
    `),
    J('bartender', `
      I've cut off people for less.
      You're barred. From my life.
      Last orders on that attitude.
      I've heard better insults from guys who could barely stand.
      I'll pour you a glass of shut up.
      Tab's closed, pal.
      You'd get cut off before your first round.
      Cute. Now go home.
      I've thrown bigger men out of nicer bars.
      Want ice with that?
      I deal with drunks who are nicer than you sober.
      Even the bar stool's got more personality.
      That's on the house. Now leave.
      I'll put you on the list. Not the good one.
      You're watered down, friend.
    `),
    J('realtor', `
      I've had nicer comments on a damp basement.
      You're a fixer-upper, mate.
      That's not going to raise your value.
      I've dealt with sellers who were scarier than you.
      Location, location, go away.
      You're like a house with no foundations.
      That attitude would kill any sale.
      I'll list you as needs work.
      Charming. Like a flat over a nightclub.
      You've got the curb appeal of a skip.
      Sorry, not interested. Not even at a discount.
      I've sold houses with ghosts nicer than you.
      Your offer has been rejected.
      I'd value you at nothing.
      Off the market. Permanently.
    `),
    J('plumber', `
      You've got a leak in your head.
      I've unblocked worse than you.
      Your mouth's like a burst pipe.
      Talk's cheap. My call-out fee isn't.
      I've seen drains with more class.
      You need a plunger, mate. For your brain.
      I'll flush that right where it belongs.
      You're all pressure, no flow.
      Shut it off at the mains, would you?
      I've crawled through worse to get here.
      You're the U-bend of people.
      Watch it. I've got a wrench.
      Something's backed up in you, pal.
      I've been splashed with nicer things.
      You'd fail an inspection.
    `),
    J('gardener', `
      I've pulled up weeds with more charm.
      You need a good pruning.
      You're all thorns and no rose.
      I'll put you on the compost heap.
      Even the slugs have better manners.
      Go dig a hole. Then sit in it.
      I'll trim you like a hedge.
      You're a dandelion, mate. Everywhere and nobody wants you.
      Rotten roots, that's your problem.
      I've had nicer things on my boots.
      You need more sunshine and less mouth.
      Go and stand in the shade, I can't see you.
      That's fertiliser talk.
      I'll mow over that.
      Nothing grows in sour soil. Look at you.
    `),
    J('cleaner', `
      I've cleaned up worse than you.
      You're the kind of mess I leave for the morning shift.
      I'll sweep you under the rug.
      Mind the wet floor on your way out.
      I clean toilets for a living. You don't scare me.
      You've got the manners of a full bin.
      I'd mop the floor with you, but I'm on my break.
      I scrub stains like you off every night.
      Even bleach couldn't fix your attitude.
      Go on, get out of my way. I'm working.
      You're nothing a bit of elbow grease can't sort.
      I've cleaned up after bankers. You're a beginner.
      That's dirtier than the ninth floor bathroom.
      I'll put you out with the recycling.
      You're the smudge I can never get off a window.
    `),
    J('journalist', `
      Can I quote you on that?
      That's going in my next column.
      Great material. Thanks.
      Spell your name for me?
      I've been threatened by better than you.
      You'll be the anonymous source of rudeness.
      Off the record? You're an idiot.
      That's not news. That's noise.
      I've interviewed killers with more charm.
      Keep talking. It's a slow news day.
      Your comments have been noted and will be ignored.
      I've had editors cut deeper than that.
      Headline: local man embarrasses himself.
      I'll see you in the letters page.
      You're page twenty material at best.
    `),
  ],
};
