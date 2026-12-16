/** Chat and comebacks: mechanic, influencer, security, sailor, teacher, gamer, conspiracy, parent, office. */
import { J, type JobLines } from './util';

export const JOBS3: JobLines = {
  smalltalk: [
    // ---- mechanic ----
    J('mechanic', `
      Clutch on that thing sounds like a blender full of forks. Bring it by sometime.
      Everyone drives these hills in the wrong gear. I'm not complaining, it pays my rent.
      If your car makes a noise, it's trying to tell you something. Usually money.
      Old muscle cars are the best. No computers, no beeping, just noise and bad decisions.
      Parking brake. On a hill. Always. I've towed too many cars out of shop windows.
      Fuel gauge on half the cars in this city lies. Fill up before you think you need to.
      Somebody brought in a car with a squirrel living in the air filter. Squirrel was fine. Filter wasn't.
      Tyres are the only thing touching the road. People spend more on the stereo.
      I can hear a bad wheel bearing from across the street. It's a curse at parties.
      People come in saying it went bang and then it went clunk. That's my whole diagnosis right there.
      A cracked windscreen spreads like gossip. Get it sorted early.
      Kerbs in this city eat alloy wheels. Every second car I see has a scraped rim.
      A burst tyre at speed pulls you hard to that side. Ease off, don't stamp on the brake.
      Rain makes the roads like soap for the first hour. All the oil comes up.
      I've got grease in my fingerprints. Permanent. The police could never catch me.
      Fleet vans come in with the same broken mirror every week. Those drivers hate mirrors.
      The body shop down the road can make a car look brand new in an afternoon. Don't ask what it was before.
      A smoking engine is a car asking you politely to stop. A burning one is screaming it. Get out and walk away.
      Fancy sports cars are lovely until they meet a speed bump. Then they're my best customers.
      A good mechanic tells you what not to fix. A bad one fixes everything twice.
      I've got a pickup with three hundred thousand miles on it. Never let me down. Never let me sleep either.
      Engines are honest. People lie about how they drive, but the engine tells me everything.
      Some customers name their cars. I always use the name. They tip better.
      Never buy a car in the rain. Wet paint hides every scratch.
      Off-road tyres on a city car is like hiking boots to a wedding. Looks tough, does nothing.
    `),
    J('mechanic', `
      I just finished my apprenticeship. Still get sent to fetch a tin of tartan paint now and then.
      I rebuilt an engine on my own for the first time last month. Ran first go. I nearly cried.
      My dad's a mechanic. Grandad was too. I tried being a chef for a year. Didn't stick.
    `, { age: 'young' }),
    J('mechanic', `
      I've been under cars for thirty-five years. My back's shaped like a spanner.
      They don't make cars you can fix anymore. You plug in a computer and it tells you to buy a new computer.
      I remember when a tune-up was a screwdriver and twenty minutes.
    `, { age: ['adult', 'old'] }),
    J('mechanic', `
      Guys come in and ask to speak to the mechanic. I hand them the invoice. That shuts them up.
      I run the garage with my sister. Two women, one lift and a waiting list three weeks long.
    `, { sex: 'f' }),
    J('mechanic', `
      My hands are never clean. My wife's given up. She just hands me a towel at the door.
      I can fix any car on the road. Can't fix the dripping tap in my kitchen. Not my department.
    `, { sex: 'm' }),

    // ---- influencer ----
    J('influencer', `
      Hold on, the light's perfect. Okay. Hi. Sorry, it's for the Loopr.
      I have forty thousand followers and none of them have ever helped me move.
      This street gets amazing engagement. Something about the murals.
      Do you think this angle makes the fog look intentional?
      I'm doing a series on hidden food spots. The trick is, they stop being hidden.
      If you see yourself in a video tomorrow, no you didn't.
      My ring light broke this morning. I've been living by the light of my phone ever since.
      Brands send me free stuff all the time. Last week it was a toothbrush that talks. It won't stop.
      People think it's easy. It took forty takes to make that coffee look casual.
      I've got a video going viral right now. About a pigeon. Not even my best work.
      My mum asks what I do. I say marketing. It's close enough.
      The canals at sunset are the most photographed thing in the city. I'm part of the problem.
      I've been doing a series on the best views. The clock tower stairs win. Tell no one.
      My comment section is half love, half people asking if my hair is real. It's real. Mostly.
      I spent four hours editing a fifteen-second video. Fifteen seconds. Four hours.
      A cafe once gave me a free lunch for a post. The post got eleven likes. They never forgave me.
      I've walked into a lamppost twice this week while filming. Once on purpose. Content.
      There's a new dessert in Lantern Row everyone's queueing for. I've had four. For work.
      I'm doing a day-in-my-life video. My life is mostly sitting here waiting for the light.
      The algorithm changed again. Yesterday I was famous. Today I'm just someone talking to a lamppost.
      My best friend is my editor. She hates me by Thursday every week.
      Fog is so moody. It's like a filter that's real. I love this city for that.
      Everyone wants to be seen and nobody wants to be filmed. I live in that gap.
      I posted my breakfast and got three thousand likes. I posted my charity drive and got forty.
      Can I get you in the background? Just walk past looking mysterious. Perfect. Thank you.
    `),
    J('influencer', `
      I've been doing this since I was sixteen. My whole adolescence is online. Every haircut.
      My friends are all creators. We go to dinner and film each other eating. It's a weird life.
    `, { age: 'young' }),
    J('influencer', `
      I started posting after my divorce. Cooking videos. Now I have more followers than my ex has friends.
      My teenager is mortified that I'm more popular online than her. Good. Character building.
    `, { age: ['adult', 'old'] }),
    J('influencer', `
      I get so many messages from strange men. I've got a filter for those too.
      My makeup is a twenty-minute routine for a five-second clip. That's the industry.
    `, { sex: 'f' }),
    J('influencer', `
      My channel's about fitness and street food. I'm aware those two cancel out.
      I tried a challenge where I didn't speak for a day. I lost followers. They missed my voice, apparently.
    `, { sex: 'm' }),
    J('influencer', `
      Golden hour. Don't talk to me for the next ten minutes. Okay, you can talk. Quietly.
      The neon comes on at dusk and everything looks like a music video. My favourite hour.
    `, { time: 'evening' }),

    // ---- security ----
    J('security', `
      Night shift at a bank. Twelve cameras, one thermos and a crossword.
      People think the vault is the hard part. Nah. It's the boredom.
      Silent alarm goes straight to the station. You hear nothing. They hear everything.
      I keep an eye on everybody. Including you. Especially you, now that we're talking.
      The armoured vans come through regular as rain. Those drivers are serious people.
      Best part of the job? The vending machine on floor three. It gives two candy bars sometimes.
      Cameras see more than you think. They see less than the boss thinks, though.
      Every store's got a camera above the counter. Most people never look up.
      I patrol the same corridor forty times a night. I've named every crack in the floor.
      I once caught a burglar because he sneezed. He apologised. Polite fella.
      Twelve hours sitting, then I go home and sit some more. My back hates this job.
      I've seen people do the strangest things when they think the lobby's empty. Dancing, mostly.
      My radio's on channel three. Nobody ever calls on channel three.
      The cleaners are the real security. They know every door and every key.
      I've got a torch that could light up a stadium. Only ever used it to find my car keys.
      I'm paid to stand here and look serious. Most days I'm thinking about lunch.
      The trick is to look like you're watching even when you're asleep. Years of practice.
      Kids try to sneak into the office tower to skate in the car park. I let them have ten minutes.
      Tower lobbies downtown all have the same marble and the same echo. I've worked six of them.
      People get angry at the badge reader like it's personal. It's a badge reader.
      I took this job for the quiet. It is quiet. Too quiet. I've started talking to the fern.
      We had a fire drill and one guy refused to leave his desk. Took two of us and a doughnut.
      You learn to read people by how they walk into a lobby. Nervous ones walk too slow.
      If someone runs through a door I'm watching, I just write it down. I'm not paid to chase.
      Night shift tip: never drink the coffee after three. It turns into tar.
    `),
    J('security', `
      I'm doing this while I study criminology. Real-life homework, every night.
      I wanted to be a cop. Failed the eye test. So I watch screens instead. Irony.
    `, { age: 'young' }),
    J('security', `
      Twenty years on doors and desks. Clubs, banks, a hospital. The bank was the quietest. Also the scariest.
      I'm two years off retirement. I'm counting every shift like a prisoner scratching a wall.
      I was a doorman at a club for ten years. Now I guard a bank. Same job, fewer fights.
    `, { age: ['adult', 'old'] }),
    J('security', `
      They put me on the front desk because they think a woman looks friendly. Then I tell people no and they learn.
      I do the women's bag checks at the arena. You wouldn't believe what people try to bring to a concert.
    `, { sex: 'f' }),
    J('security', `
      Long night. Nothing on the cameras but a fox and my own reflection.
      Three in the morning is the slowest hour in the world. Ask any guard.
    `, { time: 'night' }),

    // ---- sailor ----
    J('sailor', `
      Container ships come in at all hours. The cranes never sleep, so neither do we.
      Things fall off pallets at the docks sometimes. Nobody knows how. Nobody asks.
      Dogpatch Yards used to be all shipbuilding. Now it's half breweries.
      Salt gets in everything. My car, my boots, my bones.
      Union pays well. Back pays later.
      If you're looking for work down at the docks, don't. Unless you're looking for the other kind of work.
      I can lash a container in the dark with frozen fingers. Can't tie a tie.
      Forty-foot boxes swinging above your head all day. You learn to look up.
      Everything you own came through a dock somewhere. Your shoes, your phone, your bananas.
      The night shift on the quays is half fog, half floodlights. Feels like another planet.
      We had a container break open once. Full of rubber ducks. Thousands. Kids came from all over.
      The harbour pilot boards ships the size of streets by climbing a rope ladder. I'd rather not.
      There's a café by gate four that does the best fried egg sandwich in the city. Ask for Dina.
      Ships' crews come ashore for six hours and want to see the whole city. We point them at the Wharf.
      The cranes sound like whales at night. Long low moans. You get used to it.
      Seagulls on the docks are the size of dogs. They fear nothing. Not even forklifts.
      I've been to every port on the coast and this one's the windiest. Hold on to your hat.
      Forklift races at lunch. Strictly unofficial. Strictly forbidden. Strictly happens every Friday.
      The boss counts every box twice. Somebody still counts them a third time when he's gone.
      You can smell the weather coming off the bay. Rain smells like iron.
      I spent ten years at sea before I came ashore. Still sleep better on a boat.
      Every scar on these hands is from rope. Rope is not your friend.
      Customs guys are all right. Unless you've got something to hide. Then they're very all right.
      There's a tattoo parlour by the dock gate that's been open for seventy years. Sailors' tradition.
      The tide doesn't wait for anyone. Not even the harbour master.
    `),
    J('sailor', `
      I came in as a casual at nineteen. Now I'm a crane driver. Best view in the city, from up there.
      My mates think dock work is all strength. It's mostly waiting and then a lot of strength.
    `, { age: 'young' }),
    J('sailor', `
      Forty years on these docks. I've seen ships go from rope and sweat to computers and one man.
      My old man worked these quays before me. He'd not recognise them now.
      I'll retire to a little boat on the canal. Not a working boat. A boat for sitting on.
    `, { age: ['adult', 'old'] }),
    J('sailor', `
      I'm the only woman on my crew. They stopped swearing around me in week one. Started again in week two.
      I drive a straddle carrier. Biggest vehicle in the yard. Nobody argues with me in traffic.
    `, { sex: 'f' }),
    J('sailor', `
      Rain on the docks means wet ropes and slow cranes. And very short tempers.
      The yard's a mud pit in this weather. My boots weigh a ton each.
    `, { weather: 'rain' }),

    // ---- teacher ----
    J('teacher', `
      Thirty kids, one stapler. The stapler is the real teacher.
      Field trip to the aquarium next week. Pray for me.
      I buy my own classroom supplies. I'm basically a charity with a pension.
      A seven-year-old asked me today if fog is just clouds being lazy. I said yes.
      Summer break is a myth told to keep morale up.
      Grading papers on the bus. Somebody's essay is about a dragon who does taxes. A plus.
      I've confiscated eleven phones this week. My drawer is a phone shop.
      I can hear a whisper at the back of the class from forty feet. Can't hear my own doorbell.
      Parents' evening is tomorrow. Three hours of telling people their children are lovely and chatty.
      Every child in my class has a cold. I've had it since September. It's the same cold.
      I teach history. The kids think anything before their phones was the stone age.
      I've got glitter in my hair from a craft lesson. It's been three days. It's not coming out.
      The staff room kettle is the heart of the school. If it breaks, morale breaks.
      I eat lunch in eight minutes standing up. That's the teaching diet.
      My red pen budget this year is bigger than my holiday budget.
      We did a lesson on the River Wend. Half the class thought it was a person called Wendy.
      A kid told me I look like a wizard from a cartoon. I took it as a compliment.
      The photocopier jams every time there's a deadline. It knows.
      My favourite student asked me what I do at the weekend. Marking, love. I do marking.
      Teaching maths to teenagers is like explaining a joke to a cat.
      Wet play is the worst phrase in the English language. Thirty kids, one classroom, no outside.
      A kid gave me a drawing of me as a dinosaur. It's on my fridge. I'm a very good dinosaur.
      You know you're a teacher when you shush people at the cinema by instinct.
      Every September I swear I'll be organised. By October I'm a pile of worksheets with legs.
    `),
    J('teacher', `
      I'm a newly qualified teacher. I've aged five years in one term.
      The kids look up my social media. I had to delete everything from university. Everything.
      My students say I'm the cool teacher. I'm the youngest teacher. It's not the same thing.
    `, { age: 'young' }),
    J('teacher', `
      I've taught for thirty years. Now I'm teaching the children of my old students. Some of them are worse.
      I've seen the curriculum change seven times. I still teach the same good stuff in between.
      Retirement's in four years. I'm going to sleep until noon and never hear a bell again.
    `, { age: ['adult', 'old'] }),
    J('teacher', `
      I've got a voice that can stop a playground fight at fifty metres. My own kids hate it.
      I've been called mum by accident four times this week. I take it as a sign I'm doing it right.
      Head of year. I'm basically a mum to two hundred teenagers. None of them call.
    `, { sex: 'f' }),
    J('teacher', `
      I'm the PE teacher. Everyone thinks I just throw balls at kids. I mostly find lost shoes.
      Only male teacher in a primary school. I'm the designated spider remover.
    `, { sex: 'm' }),

    // ---- gamer ----
    J('gamer', `
      Stayed up till four in a raid. Worth it. Mostly.
      Touching grass right now. Under protest.
      Ever played Rail Dash on the arcade machines? It's how I keep my reflexes sharp.
      My setup has more lights than this whole street at night.
      I'm only outside because the power went out.
      Speedrunning my errands. Current personal best: still bad.
      I've got a gaming chair that cost more than my bed. Priorities.
      There's an arcade cabinet in a diner near here. One dollar a go. I'm on the leaderboard.
      My team lost because someone went to get a sandwich. A sandwich. In the final round.
      I play a game where I farm vegetables. I've never grown a real one.
      I've got thirty hours in a game where you just deliver parcels. It's very calming. Don't judge.
      My eyes are dry, my thumbs are sore and my mum thinks I'm a doctor now. I'm not.
      Headphones on, world off. That's the dream.
      I lost a match to a twelve-year-old who said some things about my family. I'm still thinking about it.
      I read the patch notes like a newspaper. Every word.
      Real life graphics are amazing but the story's slow and there's no save button.
      I've got a streaming channel. Six viewers. Four of them are bots. One's my sister.
      I'm good at games where you plan. In real life I don't plan. I just respawn.
      My friend group is entirely people I've never met. We talk every night.
      I play the arcade cabinets old-school. No phone, just a joystick and spite.
      Someone in my game was named after a sandwich. We had a great time. I miss him.
      I had to go outside to buy snacks. The light hurt. I'm going back in soon.
      My controller's held together with tape. It's lucky tape. I'm not changing it.
      Do you ever see a building and think that's a good spot for a sniper? Just me?
      I ranked up last night. Nobody in my real life understands why that matters. You understand, right?
    `),
    J('gamer', `
      I'm thirty-eight and I play more than my teenage son. He's embarrassed. I'm winning.
      I've been gaming since the cartridge days. Blew in them to make them work. Still do it to everything.
    `, { age: ['adult', 'old'] }),
    J('gamer', `
      In voice chat, nobody believes I'm a girl till I beat them. Then they say I'm a guy pretending.
      My channel's growing. Mostly people come to see me play horror games and scream.
    `, { sex: 'f' }),
    J('gamer', `
      My girlfriend says it's her or the game. I'm considering it. Kidding. Mostly.
      I can't grow a beard but I can land a headshot from across a map.
    `, { sex: 'm' }),
    J('gamer', `
      Midnight snack run. Back in the game in ten minutes. Team's waiting.
      The night is young, my friend. And so is the server.
    `, { time: 'night' }),

    // ---- conspiracy ----
    J('conspiracy', `
      The fog is a government cooling system. Think about it. Why else is it always here at four?
      The cable cars don't run on cables. Where are the cables? Exactly.
      The sea lions are watching. They report to someone. Probably the gulls.
      Why does every bank have the same carpet? Coordination.
      I don't trust anyone who says have a nice day. What do they know?
      The clock tower in Westgate is one minute fast. On purpose. Somebody's buying that minute.
      Every traffic light in this city is timed to make you stop near a camera. Look next time.
      The metro goes deeper than they say. I've heard the trains under the trains.
      The army base has three helicopters. Two on the pad. Where's the third? Nobody asks.
      I wrapped my phone in foil. It still rings. Who's calling it? I'm not answering.
      Why are all the hedges in Palm Crest the same height? Who's measuring them? At night?
      Pigeons don't have babies. Have you ever seen a baby pigeon? Think about it.
      They put the lake in the middle of the city to hide what's under it. Mirror Lake. Mirror. Reflect on that.
      I count the police cars every day. The numbers don't add up. Some days more, some days fewer.
      The news says the bank got robbed. Did it? Or did the bank rob itself? Insurance, friend.
      The gulls only scream when the satellites pass over. I have a chart.
      Why do the streetlights flicker on Tuesdays? Updates. Downloading. Into us.
      I've got a notebook of licence plates. Same white van passes me every morning. Every. Morning.
      The dumplings in Lantern Row are perfect. Too perfect. I've had seven. I'm still investigating.
      The tide comes in twice a day. Who scheduled that? Coincidence? Twice?
      The buses always have empty seats in the back. They keep them for someone. But who?
      They say the river flows to the sea. Then why does it come back up at high tide? Hmm?
      My neighbour has a satellite dish pointing at my flat. I've pointed a colander back. Stalemate.
      Have you ever seen the mayor and a sea lion in the same room? No. Me neither.
      I don't drink tap water. It's not the water. It's the taps. They listen.
    `),
    J('conspiracy', `
      I was an engineer for thirty years. That's how I know what they're hiding in the drains.
      I've been writing to the council since before you were born. They've never answered. That's an answer.
      In my day the conspiracies were simpler. Now there's an internet full of them and they all disagree.
    `, { age: 'old' }),
    J('conspiracy', `
      I've got a podcast about all of this. Nine listeners. Nine. That's a lot when you think about it.
      My flatmate says I need to log off. That's what someone who's in on it would say.
    `, { age: 'young' }),
    J('conspiracy', `
      Night's when the real stuff happens. Look at the sky. That light is not a plane.
      The helicopters fly lower after midnight. Why? What are they listening for?
    `, { time: 'night' }),
    J('conspiracy', `
      Fog machine's running full blast today. Somebody's hiding something on the bay.
      You call this fog. I call it a curtain. What's behind it? Exactly.
    `, { weather: 'fog' }),

    // ---- parent ----
    J('parent', `
      Two kids, one stroller, zero sleep. Ask me anything about cartoons.
      Do you know a playground that isn't on a forty-degree hill?
      My toddler licked a pole today. A city pole. We're going to the doctor anyway, so.
      Daycare costs more than my rent. My rent costs more than a small car.
      I used to have hobbies. Now I have snack bags in every pocket.
      If you see a small shoe on the pavement, it's ours. They keep throwing it.
      My kid asked why the sky is blue. I said fog. He believed me. We live here.
      I've watched the same cartoon about a singing tractor four hundred times. I know every word.
      Bedtime is a two-hour negotiation. They should send me to peace talks.
      My eldest wants a phone. She's seven. I didn't have a phone till I was twenty.
      The swings at Founders Park are the only ones without a queue. Don't tell anyone.
      I haven't finished a hot cup of coffee since my son was born. Not one.
      School run in the rain. Two kids, one umbrella, and I'm the one who gets wet.
      Every birthday party is at the same soft play. I know the staff by name.
      My daughter told her teacher I sleep all day. I work nights. Now the school thinks I'm a vampire.
      The ducks at the canal get half our bread and all of my patience.
      I found a raisin in my sock this morning. I don't know how. I don't want to know.
      Kids' shoes cost more than mine and last six weeks.
      My son wants to be a police officer. Last week it was a bin lorry. Before that, a dinosaur.
      Parents at the school gate are a whole political system. I keep my head down.
      The bus is a nightmare with a pram. Drivers are kind, but everybody else glares.
      I'm out without the kids for the first time in a month. I don't know what to do with my hands.
      My baby's first word was gull. We live by the water. Makes sense.
      I've learned to sleep in four-minute bursts. I'm basically a soldier now.
      You can tell a parent by the stain on their shoulder. Mine's yoghurt. Today.
    `),
    J('parent', `
      I'm a young mum. People assume I'm the big sister. I let them.
      We had the baby at twenty-three. All my friends are going travelling and I'm going to bed at nine.
    `, { age: 'young', sex: 'f' }),
    J('parent', `
      Became a dad at twenty-four. My mates were still partying. I was learning to fold a pram.
      My little girl paints my nails when I fall asleep on the sofa. I go to work like that. I don't care.
    `, { age: 'young', sex: 'm' }),
    J('parent', `
      My teenagers don't speak to me in public. I'm a walking embarrassment, apparently. I wave anyway.
      My kids are at uni now. The house is quiet. I hate it. I love it. I hate it.
      My son learned to drive this year. I've aged ten years. Every corner is a little death.
    `, { age: ['adult', 'old'] }),
    J('parent', `
      I'm the only dad at the baby group. They treat me like a hero for showing up. Mums don't get that.
      I can do pigtails now. Took me a year of videos. Now I'm the best in the family.
    `, { sex: 'm' }),
    J('parent', `
      Mum guilt is real. I'm out for an hour and I feel like I've abandoned them in a forest.
      I've got a degree in chemistry and I spend my days explaining why we don't eat crayons.
    `, { sex: 'f' }),

    // ---- office ----
    J('office', `
      I've been in meetings since eight. I'm outside now because the fire alarm went off. Best part of the day.
      My desk faces a wall. Not a window. A wall. With a poster about teamwork on it.
      I sit next to a man who eats fish at his desk every day. Every day.
      Someone stole my yoghurt from the office fridge. I've labelled the next one with a warning.
      I've been reply-all bombed three times this morning. Somebody please stop the emails.
      Casual Friday at my office means a slightly less dark shade of grey.
      I spent an hour making a spreadsheet look nice. It's still a spreadsheet.
      The printer on our floor is possessed. It prints at night. Nobody's sent anything.
      My lunch break is thirty minutes. I spend twenty of it queueing at the sandwich place.
      We had a team building day at the lake. I fell in the canoe. Team built. Me humiliated.
      They moved us to hot desks. Now I spend my mornings hunting for a chair like a seagull.
      There's a cake in the kitchen every Friday for someone's birthday. I've never met any of them.
      I've worked here six years and I still don't know what our department does.
      Every email I get starts with just checking in. Check out. Please.
      I spend my commute reading the news and my workday pretending not to.
      My boss says let's take this offline. We're in a room. We're already offline.
      The lifts in our tower have a mind of their own. One of them only goes to floor nine.
      I've got four hundred unread emails. I've decided they're not my problem anymore.
      Someone put a plant on my desk to brighten it up. It died. The plant gave up before me.
      Office gossip is the only thing that moves fast in our building.
      I stand up every hour like my watch tells me. Then I sit right back down.
      My job is moving numbers from one box to another box. It pays well. I don't think about it.
      The office has free fruit. It's always bananas. Always slightly too green.
      The air conditioning at work is set to arctic. I wear a scarf in summer.
      Five o'clock is the most beautiful sound in the world. Especially on a Friday.
    `),
    J('office', `
      Two years out of uni and I already have a lanyard tan.
      I'm on a graduate scheme. That means I rotate through every department and get lost in each one.
      My mum asks what I do at work. I send her my job title and she sends back a question mark.
    `, { age: 'young' }),
    J('office', `
      I've been at the same company eighteen years. They gave me a pin. I've been looking for a sign.
      I remember when offices had walls and doors. Now we have open plan and earplugs.
      Eight years to retirement. I've got it on a countdown on my desktop.
    `, { age: ['adult', 'old'] }),
    J('office', `
      I've been asked to take notes in every meeting for five years. I'm a senior manager.
      I keep heels at my desk and walk to work in trainers. Fair warning to the shoe industry.
    `, { sex: 'f' }),
    J('office', `
      My tie is clip-on. Don't tell anyone. Nobody knows how to tie them anymore.
      I'm in charge of the office football sweep. Biggest responsibility I've had all year.
    `, { sex: 'm' }),
    J('office', `
      Morning commute. Two buses and a walk. I'm already behind and I'm not even at my desk.
      Coffee first. Then I'll be a person. Then, maybe, an employee.
    `, { time: 'morning' }),
    J('office', `
      Finally free. That last meeting could have been a sticky note.
      Late again. The quarterly report doesn't write itself. Mostly I write it while crying.
    `, { time: ['evening', 'night'] }),
  ],

  retort: [
    J('mechanic', `
      I've loosened tighter nuts than you.
      Your attitude needs an alignment.
      Keep talking. Labour rate goes up.
      You run rough, mate. Need a service.
      I've had engines with better manners.
      Your mouth's leaking like an old gasket.
      I'll put you on the lift and see what's wrong underneath.
      All rev and no torque, you.
      Spark plug for a brain, that's your problem.
      I've jump-started better men than you.
      Something in your head's knocking. Get it checked.
      You sound like a slipping fan belt.
      I'd quote you, but you're not worth fixing.
      Bodywork's fine. It's the engine that's knackered.
      I'll stick a warning light on you.
    `),
    J('influencer', `
      Oh, that is going straight in a video.
      Thanks for the content, honestly.
      Ratio.
      I'll blur your face out. For your own sake.
      Love that for you. Not really.
      You're giving bitter.
      I've had worse in my comments before breakfast.
      This is getting cut. Like you from my life.
      Sorry, you're not on brand.
      Are you even verified?
      That's a lot of energy from someone with no followers.
      I'm blocking you in real life now.
      Bless. You tried.
      That's so last year.
      Stay pressed, babe.
    `),
    J('security', `
      Careful. I've got a radio and nothing to do.
      I get paid to be unimpressed.
      I'm writing that down. Literally.
      You're on camera, genius. Smile.
      I've stared down drunks bigger than you.
      Keep it moving, pal.
      I've turned away better than you at the door.
      Twelve years on the door. You're nothing new.
      You're not on the list.
      Want me to call it in? I'm bored enough.
      I've got all night. You don't.
      Your face just went in the incident log.
      That's adorable. Move along.
      I eat guys like you for my break.
      Sure, tough guy. Off you go.
    `),
    J('sailor', `
      Watch it. Docks are slippery.
      I've moved bigger problems than you with a forklift.
      Big mouth, small boat.
      I've been sworn at by captains in six languages.
      You'd sink in a puddle.
      Go swab something.
      You're barnacle level, mate.
      I'll crate you up and ship you somewhere cold.
      Say that on the quay at night. Go on.
      I've seen bilge water with more character.
      Your mouth's bigger than a container ship.
      You're all anchor and no sail.
      Mind the edge. It's a long way down.
      I've tied knots smarter than you.
      Off you go, landlubber.
    `),
    J('teacher', `
      I have a detention slip with your name on it.
      I've heard better insults from fourth graders.
      Inside voice, please.
      Would you like to share that with the whole class?
      That's going straight to the head teacher.
      I'll wait. I'm used to waiting for people to grow up.
      Your spelling is probably terrible too.
      See me after.
      Is that the best you've got? A seven-year-old called me a potato yesterday.
      I'm not angry. I'm just disappointed.
      Hands up if you think that was clever. No hands. Right.
      Write it out a hundred times. Maybe it'll sink in.
      That's a C minus, at best.
      Use your words. Better ones.
      I've marked essays with more sense in them.
    `),
    J('gamer', `
      Skill issue.
      Reported.
      Okay, unsubscribe.
      Get good.
      You talk like a tutorial level.
      Muted.
      You're lagging, man.
      That's a noob move.
      Respawn somewhere else.
      Uninstall yourself.
      You're an easy boss fight.
      Low effort. Low score.
      Quit while you're behind.
      Cringe. Big cringe.
      Game over, buddy.
    `),
    J('conspiracy', `
      That's exactly what they'd want you to say.
      Interesting. Who sent you?
      I'm writing your face down. In my book.
      Nice try, agent.
      They pay you per insult or by the hour?
      You're a plant. I knew it. I could smell the soil.
      I've been insulted by better operatives.
      Take that back to headquarters.
      Your handlers will be disappointed.
      That's a coded message, isn't it?
      I'm onto you.
      You're definitely one of them.
      Oh, the gulls sent you. Figures.
      Your words are being recorded. Not by me. By them.
      Go on, report me to your satellite.
    `),
    J('parent', `
      I survive tantrums daily. Yours is cute.
      Language. There's a kid right here.
      I'm too tired to be offended.
      Do you need a nap? You sound like you need a nap.
      My two-year-old throws better insults. And food.
      I'm going to count to three.
      Use your nice words.
      I've been bitten by a toddler today. You're nothing.
      Somebody needs a time out.
      Sorry, I only speak tired.
      Was that meant to hurt? I've had a nappy explode on me this week.
      I'll tell your mother.
      You're the reason I teach my kids manners.
      That's enough screen time for you.
      Bless your heart.
    `),
    J('office', `
      Per my last email, no.
      Let's circle back to you being wrong.
      I'll schedule a meeting about it. Never.
      That's not in my job description.
      I've had performance reviews meaner than you.
      Noted. Filed. Shredded.
      I deal with middle managers all day. You're amateur hour.
      Is this a team building exercise?
      Sorry, I'm on mute.
      I'd reply, but I'm out of office.
      You've got the energy of a broken printer.
      I'll forward that to someone who cares.
      Let's take this offline. Away from me.
      That's a no from me.
      Thanks for your input. It's been ignored.
    `),
  ],
};
