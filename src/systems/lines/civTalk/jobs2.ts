/** Chat and comebacks: artist, lawyer, founder, jogger, construction, unhoused, tourist, skater, preacher. */
import { J, type JobLines } from './util';

export const JOBS2: JobLines = {
  smalltalk: [
    // ---- artist ----
    J('artist', `
      See that wall in Mission Flats? Three weeks, sixty cans, one very patient landlord.
      Everybody wants art until they see the invoice.
      Spray paint smell gets in your hair. My cat thinks I'm a hardware store.
      The light here in the afternoon is unreal. Gold for about ten minutes, then fog.
      I'm working on a piece about the ocean. Or about loneliness. The ocean is lonely, so, both.
      A gallery downtown wants my stuff. A gallery. Me. I'm still processing it.
      If you ever find paint on your shoes around here, it might be mine. Sorry.
      I painted a mural of a heron on a laundromat. Now everyone calls it the bird place.
      A man asked me to paint his dog on his garage door. Best commission of my life. Great dog.
      The best time to paint a wall is Sunday morning. No traffic, no opinions.
      My studio is a garage with a skylight and a leak. The leak is directly over my best canvas.
      Someone tagged over my mural last week. I painted a little crown on their tag. Now we're friends. Sort of.
      Every artist in the city is waiting for the same three grants. We all go to the same parties hoping to meet the judges.
      Blue is the hardest colour to get right on a wall. The sun eats it in a month.
      I sketch people on the metro. They usually notice. Some of them pose.
      Rent went up again, so my studio is now also my bedroom and my kitchen. Everything smells of turpentine.
      You ever just look at a brick wall and see a whole story waiting? No? Just me then.
      I sold a painting to a dentist. He hung it in his waiting room. Now people stare at it while they panic.
      My parents still ask when I'll get a proper job. I paint ten hours a day. It's proper.
      I paint the fog a lot. It's hard. It's grey, but it's never only grey.
      I traded a painting for a year of haircuts. Best deal I ever made.
      Old buildings are better to paint on. Rough walls hold the colour.
      Every mural in this city is a conversation. Some of them are arguments.
      I like the canals in the rain. Every reflection is a painting someone else did for free.
      The secret to art is finishing things. I'm very good at the secret to art. Almost.
    `),
    J('artist', `
      I've got a degree in fine art and a job pouring pints. I'm using both. Sort of.
      My whole friend group is artists. Our group chat is mostly asking if anyone has spare brushes.
      I post every piece online and the algorithm only likes the ones with cats in them.
    `, { age: 'young' }),
    J('artist', `
      I've been painting this city for thirty years. Half the walls I painted are gone now. Built over.
      Young artists ask me for advice. I tell them get a good chair and a better accountant.
      I had a show once that sold out in a night. Then nothing for ten years. That's the life.
    `, { age: ['adult', 'old'] }),
    J('artist', `
      Men explain my own paintings to me at openings. In front of the paintings. With me beside them.
      I paint women working. Fishers, nurses, the lady at the market. People don't paint them enough.
    `, { sex: 'f' }),
    J('artist', `
      I've got paint under my nails permanently. My mum says I look like a mechanic. Close enough.
      I paint big. Six metres high on a ladder. My knees are not artists. They want out.
    `, { sex: 'm' }),
    J('artist', `
      Night painting is best. Under a streetlamp, the colours lie to you, and the lies come out interesting.
      I'm heading to a wall in the docks. Landlord said I could. Mostly said I could.
    `, { time: ['evening', 'night'] }),

    // ---- lawyer ----
    J('lawyer', `
      I bill in six-minute increments. This conversation is costing someone money.
      My advice, free of charge: never say anything to the police without someone like me.
      I have four phones and they all hate me.
      The courthouse coffee is technically a crime. I may take the case.
      Contracts are just promises with fonts.
      I've seen people talk themselves into five years. Silence is golden. Literally, for me.
      If anyone ever asks, you were at home all night. Hypothetically.
      The Law Courts in Westgate have the worst lifts in the city. I take the stairs and arrive sweaty and furious.
      I spent nine hours today arguing about a comma. I won. The comma stays.
      Clients lie to me all the time. It's fine. I just need them to lie consistently.
      People think it's all dramatic speeches. It's mostly paper. Mountains of paper.
      Judges remember everything. They remember the tie you wore three years ago.
      I've read so many contracts I start reading the small print on cereal boxes.
      Never sign anything you haven't read. Never read anything you're not paid to read. That's the balance.
      My office overlooks the river. I've never had time to look at it.
      Somebody slipped on ice outside my building and tried to hire me to sue my own building.
      Every argument at a dinner party, someone turns to me. I'm off duty. I'm still right, but I'm off duty.
      Plea bargains are like haggling at a market, but someone's freedom is the fruit.
      I keep a pair of trainers under my desk for running from the court to the car park.
      Witnesses are funny. Three people see the same crash and describe three different cars.
      The police will say they just want a quick chat. There is no such thing as a quick chat.
      I won a big case this morning. Celebrating with a sandwich at my desk. That's the glamour.
      I could tell you about my day, but then I'd have to invoice you for it.
      My clients call me at midnight. Always midnight. Nobody commits a crime and calls at lunch.
      The law is slow because people are complicated. Also because lawyers bill by the hour.
    `),
    J('lawyer', `
      First-year associate. I sleep under my desk on Thursdays. It's not even a joke.
      I've got student debt the size of a small house and an office the size of a cupboard.
      My parents tell everyone I'm a lawyer. I mostly photocopy things for lawyers.
    `, { age: 'young' }),
    J('lawyer', `
      Thirty years at the bar. I've argued in front of judges I went to school with. They still overrule me.
      I'm a partner now. Means I get the corner office and the blame.
      I used to want to change the world. Now I want my clients to read their emails.
    `, { age: ['adult', 'old'] }),
    J('lawyer', `
      I've been mistaken for the stenographer more times than I've lost a case. And I almost never lose.
      I wear heels to court and trainers to the car. The switch happens in the lift.
    `, { sex: 'f' }),
    J('lawyer', `
      I own seven identical navy suits. Juries trust navy. I've tested it.
      My tie has a stain from lunch and a closing argument at three. Priorities.
    `, { sex: 'm' }),

    // ---- founder ----
    J('founder', `
      We're disrupting laundry. With an app. And a guy named Kevin who does the laundry.
      I pitched eleven investors this week. Twelve if you count my mom. She passed.
      Our burn rate is fine. Mostly. Okay, it's a bonfire.
      Do you want to try our beta? It's a social network for houseplants.
      Sleep is a growth opportunity I'm choosing not to take.
      My co-founder and I communicate exclusively through shared documents now.
      Valuation is a feeling, not a number. That's what I tell the board.
      We just hired our first employee. It's my cousin. He's very motivated by the free lunch.
      I wear the same black jumper every day so I can save my decisions for the company.
      Our office is a corner table in a cafe. We tip well so they don't kick us out.
      We pivoted three times this year. Dog walking, then dog dating, now dog insurance. Dogs are the constant.
      My elevator pitch is forty-five seconds. The lifts downtown are thirty. I'm working on it.
      Everyone in this city has an idea for an app. I just happen to have spent my savings on mine.
      We got our first paying customer today. Eleven dollars. I'm framing the receipt.
      Investors keep asking about our moat. I don't have a moat. I have a laptop and a dream.
      I'm what they call pre-revenue. It's a polite way of saying broke.
      My parents think I'm unemployed. Technically I'm the chief executive of nothing yet.
      If this works, I'll be on magazine covers. If it doesn't, I'll be on your sofa. Hypothetically.
      Failure is just data. I have a lot of data.
      I listen to business podcasts at double speed. My thoughts are now also at double speed.
      Every networking event is the same twelve people giving each other business cards.
      We're building a marketplace. A marketplace for what? We're still deciding. The market will tell us.
      I've got a board meeting at four. The board is my uncle and a man I met at a wedding.
      I'd show you a demo but the demo is mostly a slideshow right now.
      Somebody told me ninety percent of startups fail. I'm aiming for the other ten.
    `),
    J('founder', `
      I dropped out of uni to do this. My mum has not forgiven me. My bank has not forgiven me either.
      We're all under twenty-six on the team. Our oldest employee is the coffee machine.
      I've got four co-founders. We met in a hackathon at four in the morning. Bonded over cold pizza.
    `, { age: 'young' }),
    J('founder', `
      This is my third company. The first one sold, the second one sank. Third one's the charm.
      I left a corner office for this. Some days I miss the chair. Just the chair.
      My kids think I'm a professional talker. They're not wrong.
    `, { age: ['adult', 'old'] }),
    J('founder', `
      Every pitch, someone asks me who's handling the technical side. I am. I built it.
      I'm the only woman founder in our shared office. They put me on every panel and no investor shortlist.
    `, { sex: 'f' }),
    J('founder', `
      I've got a vest with our logo on it. I wear it to weddings. My girlfriend has notes.
      My business hero is my grandad. He sold fruit out of a van for forty years and never borrowed a cent.
    `, { sex: 'm' }),

    // ---- jogger ----
    J('jogger', `
      Hill repeats. Six of them. Nob Heights is a free gym with a view.
      Can't stop, heart rate zone. Okay I can stop. Hi.
      Marathon in March. I keep telling people so I can't back out.
      Best route is along the water at sunrise. Nobody around except the gulls and the regret.
      I eat a protein bar every hour. I am mostly protein bar now.
      If you see someone collapsed near the pier, it's probably me. Just nudge me.
      The loop round Mirror Lake is about five kilometres if you don't take the island path.
      I've got a watch that tells me my heart rate, my sleep and my mood. It says I'm grumpy.
      Running in this city is all uphill. Both ways. I've checked.
      I lost a toenail last week. Runners will tell you that's normal. Runners are not normal.
      There's a guy who runs past me every morning in jeans. Jeans. And he's faster than me.
      Dogs love me when I run. They want to join. Their owners do not want to join.
      My knees sound like bubble wrap when I start. By the second mile they've given up complaining.
      I run to the clock tower and back. It's the only time I see it at quarter past six.
      Running shoes are expensive. I own six pairs. Each one is for a different kind of pain.
      I signed up for a race dressed as a banana. Charity. I'm faster as a banana for some reason.
      The best feeling is the last hundred metres. The worst feeling is the first hundred.
      Pavements are crowded at lunchtime, so I run in the road by the parked cars. Dangerous, I know.
      I run at night when it's cool. The streetlights make it feel like a film.
      Never run past the docks after dark. Long dark stretches and trucks that don't look.
      I time my run so I pass the bakery as the bread comes out. That's the reward.
      My partner says I talk about running too much. I said I'd run that past them later.
      Hydration, stretching, sleep. I do one of those three properly.
      The canal paths are flat. That's why I love them. That's why I don't trust them.
      I run every day, rain or shine. Rain's honestly better. Nobody gets in the way.
    `),
    J('jogger', `
      I started running to get over a breakup. Now I'm over the breakup and addicted to running.
      My friends do yoga. I do this. We meet for brunch and compare pain.
    `, { age: 'young' }),
    J('jogger', `
      I took up running at fifty. My doctor said walk. I misheard him on purpose.
      I've run this city for twenty years. I've seen the shops change three times on every corner.
      My running club is all over sixty. We're slow, but we never stop talking.
    `, { age: ['adult', 'old'] }),
    J('jogger', `
      I run with a whistle and keys between my fingers after dark. Sad but true.
      Men shout encouragement at me from cars. I'd rather they just drove past.
    `, { sex: 'f' }),
    J('jogger', `
      My mates went to the pub. I went for a run. I'll meet them at the pub after.
      Shirtless running in this city is a mistake. The fog bites.
    `, { sex: 'm' }),
    J('jogger', `
      Sunrise run. Empty streets, gold light on the water. Best part of any day.
      Up at five and out the door by quarter past. The city's still yawning.
    `, { time: 'morning' }),

    // ---- construction ----
    J('construction', `
      They're putting up another glass tower downtown. Twenty floors of offices nobody goes to.
      Lunch is at eleven. If I'm not eating by eleven-oh-one, someone's getting hurt.
      Hard hats, steel toes, and fifteen-minute coffee breaks. Sacred.
      Built half the warehouses in Dogpatch. Every one leaks a little. That's character.
      Crane operators are wizards. I don't know how they do it. I don't want to know.
      You wake up at four in the morning for thirty years, you stop needing an alarm.
      Lift with your legs, kid. Your back only comes in one size.
      Concrete's being poured at six. If it rains, we all stand there and stare at the sky.
      The architects come round in clean shoes and point at things. We nod. Then we build what works.
      There's a pigeon nesting in our scaffolding. Foreman says she's on the payroll now.
      Twenty years I've worked on this city. I can point at buildings and tell you what's wrong inside them.
      Nobody thanks the guy who fixed the drain. But they'd notice if I didn't.
      Jackhammer from seven till four. I hear it in my sleep. My wife hears it in my snoring.
      Site's shut for an inspection. So we're inspecting the cafe across the road.
      Rain stops the crane. Wind stops the crane. A man shouting at the crane does not stop the crane.
      People think we stand around. We do. Then we work like dogs for ten hours. Both are true.
      I've got a tape measure, a pencil behind my ear and a sandwich in my hard hat. I'm ready.
      Those villa owners in Palm Crest want a pool built in a week. A week. It's a hole full of water, but still.
      Best thing about this job is you can drive past and say I built that. Worst thing is the same.
      I found an old coin under a floor we tore up. Eighteen hundreds. Gave it to the museum. They gave me a pen.
      Old buildings were made better. Thicker walls, proper wood. Now it's all boards and glue.
      You see that crack in the pavement? That'll be a pothole by spring. Mark my words.
      Every road in this city has been dug up three times since I started. Different pipe each time.
      I can read a blueprint upside down and backwards. Can't read my own kid's handwriting.
      Hi-vis is the best disguise in the world. Walk anywhere with a clipboard and nobody stops you.
    `),
    J('construction', `
      I'm an apprentice. That means I carry everything and the old boys tell me I'm doing it wrong.
      First year on site, I lost six kilos and gained a farmer's tan.
      My mates in offices don't believe I'm up at five. I don't believe it either.
    `, { age: 'young' }),
    J('construction', `
      My back's got about five years left in it. My mortgage has twelve.
      I started on sites when I was sixteen. Now I'm the one telling the apprentices to lift with their legs.
      I've worked through four recessions and one boom. The boom was worse. Nobody slept.
    `, { age: ['adult', 'old'] }),
    J('construction', `
      I drive the digger. Men see me climb down and ask where the driver went. I am the driver.
      I've got a toolbelt my nan bought me. Pink. I wear it with pride and a hammer.
    `, { sex: 'f' }),
    J('construction', `
      My missus packs my lunch with a note in it. The lads tease me. They're jealous.
      I've got hands like shovels. Can't use a phone without hitting two buttons at once.
    `, { sex: 'm' }),
    J('construction', `
      Rain day. Site's closed, pay's not. I'll take it.
      You can't pour concrete in this. You can't do anything in this. Except stand under a tarp.
    `, { weather: 'rain' }),

    // ---- unhoused ----
    J('unhoused', `
      Got a dollar? No? That's okay. Got a minute? People don't give minutes anymore.
      I used to be a sound engineer. Ask me about microphones. Nobody asks about microphones.
      That bench by the park is warm in the afternoon. Best seat in the city.
      The store clerks on this block are good people. They let you fill your water bottle.
      Police come round at night and move everyone along. Then we come back. It's a dance.
      City's got a thousand dollars of glass on every block and no public bathrooms.
      I know every alley in this neighbourhood. Shortcuts, hiding spots, the lot.
      The library lets me read all day as long as I don't sleep. I've read every book on boats.
      The church on the corner does soup on Wednesdays. Best lentils in town.
      People step over you like you're a crack in the pavement. Just saying hello costs nothing.
      I had a flat once. A dog, a job, a car. Then one bad year took the lot.
      You learn which doorways are dry and which ones leak at three in the morning.
      The bakery puts yesterday's bread out back at closing. Still warm sometimes.
      Rain's the worst. Once your socks get wet, they don't get dry again for a week.
      I keep everything I own in this bag. It's lighter than you'd think. Freedom's light.
      Some kid gave me his whole sandwich today. His mum looked horrified. Good kid.
      I watch this whole street. I see who comes and goes. Nobody notices me noticing.
      The pigeons and me have an arrangement. I share my crusts, they keep me company.
      I used to have business cards. I used to have a business. Now I have opinions and a blanket.
      A metro station's warm in winter. They kick you out at closing, but the steps keep the heat.
      I don't drink. People think I do. I just look tired because I am tired.
      Every night I sleep with one eye open. You get good at it. Better than sleep, almost.
      I've got a sister upstate. We don't talk. Maybe I'll call her. Maybe tomorrow.
      There's a nurse who stops by on Thursdays to look at my foot. Saints, those people.
      Don't feel sorry for me. Just don't walk past like I'm a bin. That's all.
    `),
    J('unhoused', `
      I left home at seventeen. Long story. I've been sofa surfing and then just surfing pavements.
      People think I'm a student because of the backpack. I let them.
    `, { age: 'young' }),
    J('unhoused', `
      I've been on these streets eleven years. I know them better than the mayor.
      I fought for this country once. Now I sit outside its banks. Funny how that goes.
      My knees don't do the cold anymore. I need a warm doorway by October.
    `, { age: ['adult', 'old'] }),
    J('unhoused', `
      I sleep near the shelter door. Safer for a woman out here. Not safe. Safer.
      I braid my hair every morning. Keeps me feeling like myself.
    `, { sex: 'f' }),
    J('unhoused', `
      Night's long out here. Talk to me a bit. It makes the hours go.
      The street's different after midnight. Quieter. Meaner sometimes. Honest, though.
    `, { time: 'night' }),
    J('unhoused', `
      Rain. Again. My cardboard's turned to porridge.
      If you've got a plastic bag spare, that's gold to me in this weather.
    `, { weather: 'rain' }),

    // ---- tourist ----
    J('tourist', `
      Everyone said bring a jacket in summer. I did not bring a jacket. I bought three.
      We rode the cable car twice. My husband nearly fell off the side both times. He loved it.
      Is the chowder in a bread bowl actually good, or is it a trick?
      The hills! Nobody told me about the hills. My calves are crying.
      Could you take our picture? Just tap the big button. No, the other big button.
      We're from out of state. Back home, nobody walks. Here, everybody walks. Uphill.
      Is it safe here at night? Asking for my mother. She's right there, glaring at you.
      Which way is the pier? My map says left, my phone says right and my wife says ask someone.
      We came for the lake and the clock tower. We've seen a lot of car parks so far.
      Is it always this foggy? I took forty photos and they're all grey.
      The canal houses are so pretty! Why do they all lean? Is that on purpose?
      We bought a day pass for the metro. We've ridden it eleven times. We don't know where we are.
      The sea lions! Have you seen the sea lions? Of course you have, you live here.
      Do people really live in those little houses on the hills? How do they get groceries up there?
      I've had three kinds of dumplings today in Lantern Row. I'm going back for a fourth.
      I'd love to see a real street race. Just from far away. Very far away.
      Is that tower the famous one? Or is it a different famous one?
      We're on a walking tour, but our guide is a podcast and it's two stops ahead of us.
      My kids want to see the army base. I said that's not a tourist thing. Is it a tourist thing?
      The bus driver was so nice. He waited while I found change. Everyone else on the bus was not so nice.
      We went to a market and I bought a fish I don't know how to cook. It's in my bag. It's looking at me.
      Do you tip here? How much? We tipped the bus driver and he looked confused.
      We're flying home tomorrow. I already miss the bread.
      My feet have blisters on blisters. I'm not stopping. I paid for this.
      Can you recommend somewhere real? Somewhere the locals go? Not where you're going, obviously.
    `),
    J('tourist', `
      Backpacking around the coast. Slept in a hostel with twelve people last night. Eleven snored.
      My friends and I are doing the whole city in two days. We've done a café and a gift shop.
      I'm here for a gap year. Gapping very hard right now. No idea where I am.
    `, { age: 'young' }),
    J('tourist', `
      My wife planned everything down to the minute. We're four minutes behind. She's not happy.
      We've been married forty years and finally took the trip. Should have done it at twenty.
      I left the camera in the hotel. Third day in a row. My husband's stopped reminding me.
    `, { age: ['adult', 'old'] }),
    J('tourist', `
      I bought a sun hat and it hasn't stopped being foggy. The hat is mocking me.
      My sister said this city was romantic. It is. I came alone. Now I'm here on purpose.
    `, { sex: 'f' }),
    J('tourist', `
      My wife sent me to find coffee twenty minutes ago. I found you instead.
      I wore shorts. Everyone told me not to. My legs are blue.
    `, { sex: 'm' }),
    J('tourist', `
      Rain on holiday. Of course. We've seen the inside of every shop in the district.
      The guidebook didn't mention the rain. I'm writing to them.
    `, { weather: 'rain' }),

    // ---- skater ----
    J('skater', `
      Rode down the big hill in Nob Heights once. Once. Still finding gravel in my elbow.
      Security guard at the plaza knows my name. We're basically friends. Who chase each other.
      New board. Fresh grip tape, smells like victory.
      Best spot in the city is behind the warehouses. Smooth concrete, zero people.
      My mom thinks I'm at the library. The library is a state of mind.
      Kickflip on flat ground, easy. Kickflip on a hill, that's how you meet a nurse.
      The ledges by City Hall are the best in town. They put metal knobs on them. We still skate them.
      I've broken my wrist twice and my phone four times. The phone was worse.
      There's a handrail by the station that's perfect. Every skater in the city has tried it. Few have landed it.
      Wet ground is ice for a skateboard. I learned that face first.
      Old guys at the skatepark are the best. They can't do much, but they cheer for everything.
      The canal bridges are nice and smooth until the cobbles. Then it's a massage you didn't ask for.
      My shoes have holes worn right where I flick the board. Every pair. Same hole.
      A tourist filmed me falling and asked me to do it again. I didn't do it again. On purpose.
      I've been working on the same trick for three months. Today I landed it. Nobody saw.
      If you hear wheels on the pavement behind you at night, it's just me. Don't freak out.
      The cops don't care much. They just shout skateboarding isn't a crime and then make it a crime.
      Drained pools in Palm Crest are the dream. I'm not saying I've been in one. I'm not not saying.
      My board's name is Doris. Don't ask.
      Bearings are everything. Cheap ones and you're pushing all day.
      The empty car park at the Galleria on Sundays. That's church for us.
      I'm saving for a camera to film my friends. Right now we use my cracked phone.
      Every scar on me has a story. This one's a curb. This one's also a curb.
      Skating is just falling with style and getting up again.
      You ever ride down a hill at night with the city lights below? Nothing beats it.
    `),
    J('skater', `
      I'm thirty-nine and still skating. My knees sound like gravel. I don't care.
      I skated these streets in the nineties. Same spots. Different knees.
    `, { age: ['adult', 'old'] }),
    J('skater', `
      The boys at the park underestimate me until I drop in. Then they don't.
      I started a girls' skate night at the park. Twenty showed up the first week.
      Pink board, scraped knees, zero apologies.
    `, { sex: 'f' }),
    J('skater', `
      My mates and I film everything. Ninety percent is us falling over. Ten percent is gold.
      My little brother wants to skate. I'm teaching him to fall first. Most important trick.
    `, { sex: 'm' }),
    J('skater', `
      Night session. Streets are empty, no security, just the lamps.
      The plaza's ours after dark. The guards go home at nine.
    `, { time: 'night' }),
    J('skater', `
      Can't skate in the rain. The board gets soggy and so does my mood.
    `, { weather: 'rain' }),

    // ---- preacher ----
    J('preacher', `
      The fog comes for us all, friend. Some days slower than others.
      You ever notice how the city hums at night? That's the sound of a million people worrying.
      Money moves through this city like the tide. In, out, never yours for long.
      Everyone's in a hurry. The pigeons? Never. Learn from the pigeons.
      I've seen what people do when they think no one's watching. Somebody is always watching.
      The bay was here before the towers and will be here after. Sleep on that.
      You carry a heavy look, stranger. Lighten it, or it'll carry you.
      Every street has a story and every story ends at the water.
      I stood on this corner forty days and spoke to anyone who'd stop. Eleven stopped. One stayed.
      A man is what he does when the rain comes. Some run. Some dance. Some stand under awnings and complain.
      The clock tower keeps time for everyone, but it never hurries. There's a lesson there.
      I don't preach any book. I preach paying attention. It's harder than any book.
      The rich man on the hill and the poor man in the doorway both dream of the same thing. Sleep.
      Kindness costs nothing and yet it's the rarest thing for sale in this city.
      Every siren you hear is someone's worst day. Say a small word for them.
      They built the banks out of marble so they'd look like temples. Think about who they want you to worship.
      You can't step in the same canal twice. Somebody wiser than me said that. Close enough.
      A gull takes what it needs and leaves the rest. Some men take the rest too.
      The lanterns in Lantern Row are lit every night by hand. Patience, friend. That's devotion.
      Your hands tell me you work. Your eyes tell me you don't rest. Rest, friend.
      I've slept in a doorway and in a palace. The dreams were the same.
      The city never sleeps because it's afraid of what it might dream.
      Look up once a day. Just once. Most people in this city never see the roofs.
      Every coin that drops in my cup has a story. Most of them are about guilt.
      Truth whispers. Lies use a megaphone. That's how you tell them apart.
    `),
    J('preacher', `
      I've stood on these corners since before you were born. The words haven't changed. The ears have.
      I was a hard man once. Drink, fists, all of it. Now I stand here and talk to strangers. Better use of breath.
      My voice is going, friend. But the message has a few more years left in it.
    `, { age: 'old' }),
    J('preacher', `
      People think a young man on a box is selling something. I'm only selling slowing down.
      I quit a job in finance to do this. My salary went to zero. My sleep went to eight hours.
    `, { age: ['young', 'adult'], sex: 'm' }),
    J('preacher', `
      They expect a man up here. They get me. I'm louder than most of them.
      I raised four children and buried a husband. I've earned the right to say a few things to strangers.
    `, { sex: 'f' }),
    J('preacher', `
      The night holds its own truths. They come out when the bars close.
      Under the streetlight, everyone's honest for about ten minutes.
    `, { time: 'night' }),
  ],

  retort: [
    J('artist', `
      Art is subjective. So is your face.
      I'll paint you. As a cautionary tale.
      Wow. Edgy. Very gallery.
      I've had worse reviews from people who matter.
      That's going on a wall. Small. In a corner. Where the dogs go.
      You're a beige wall in human form.
      Thanks. I'll paint over it.
      Every masterpiece needs a critic who doesn't get it.
      I'd sketch you, but I'm out of grey.
      Your vibe's all primer, no colour.
      Wow, you're like modern art. Confusing and a bit offensive.
      I've had pigeons leave more meaningful marks on my work.
      I'll call this piece Angry Man, Wednesday.
      I paint walls for a living. You're not even a wall. You're a fence.
      Some people make art. Some people just make noise.
    `),
    J('lawyer', `
      That sounds like defamation. Keep going.
      I'll remember your face.
      Noted, and billable.
      Objection. Irrelevant and badly phrased.
      I'd sue, but you look like you don't own anything.
      Please, continue. Witnesses love this part.
      I've cross-examined murderers. You're a parking ticket.
      You have the right to remain silent. I'd use it.
      I've had judges say worse to me before lunch.
      Strike that from the record. And from your mouth.
      Let the record show the gentleman is an idiot.
      Careful. Every word you say is going in my notes.
      I'll see you in small claims.
      Your argument has no standing.
      I charge four hundred an hour to listen to this. You're getting it free. Be grateful.
    `),
    J('founder', `
      Interesting take. Have you considered being wrong?
      I'm going to pivot away from this conversation.
      Love the passion. Hate everything else.
      I'll put that in the feedback channel. Which I don't read.
      You're not my target market.
      Great, more negative data. I thrive on it.
      Let's take this offline. Permanently.
      Not a scalable attitude, mate.
      I've been rejected by eleven investors this week. You're nothing.
      Thanks. I'm going to disrupt you now. By leaving.
      You're the kind of user we deprecate.
      This meeting could have been an email.
      Bold. Wrong, but bold.
      I've pitched to sharks. You're a goldfish.
      Let me circle back to never.
    `),
    J('jogger', `
      Cool, I ran past ruder.
      Save your breath. You need it more than me.
      I'm literally running away from you.
      I'd stop to argue, but I'm in my heart rate zone.
      You'd be out of breath before your second insult.
      Catch me if you can. You can't.
      That's a two-mile insult. I'm on a ten-mile run.
      Bye. I'm faster than this conversation.
      You sound like my left knee. Annoying and creaky.
      My watch says I don't have time for you.
      I've been heckled by hills.
      I'll think about that on mile six. Probably not.
      Keep up, if you can.
      I'm too full of endorphins to care.
      Stretch first. You'll pull something talking like that.
    `),
    J('construction', `
      You want to say that again, closer?
      I carry rebar for a living. Think it over.
      Big words from a little guy.
      I've had concrete with more personality.
      Keep going. I've got a shovel and a hole to fill.
      I've knocked down walls tougher than you.
      Mate, I've been shouted at by foremen for twenty years. You're a whisper.
      Measure twice, speak once. Try it.
      You're all scaffold and no building.
      I'll pour you a foundation and leave you in it.
      Go on, son. Mind your step on the way out.
      That's soft. Like wet plaster.
      I'll put you on the skip with the rest of the rubbish.
      I've heard worse from a cement mixer.
      You want a hard hat for that head? Might help.
    `),
    J('unhoused', `
      I've been called worse by better.
      Say what you want. I'm still free.
      You got a whole lot of house and no manners.
      I've slept in the rain. You don't scare me.
      You're poor in the ways that matter, friend.
      Keep walking. That's what you lot do best.
      I've had pigeons look down on me nicer.
      I lost everything once. You've still got your rudeness. Lucky you.
      Your mouth's bigger than your heart. Sad.
      I've survived three winters on this street. You're a light breeze.
      That's fine. I'll be here when you need directions.
      You think I've not heard that a hundred times today?
      Nobody's ever too rich to be a fool.
      Money can't buy you manners, can it?
      Spare me a kind word instead. No? Figures.
    `),
    J('tourist', `
      Wow, the locals really are friendly.
      I'm leaving a review about you.
      We came all this way for this?
      This is going in the holiday slideshow. As a warning.
      My guidebook said people here were nice. I'll be writing to them.
      Back home we'd call you a jerk. Here too, I think.
      Charming. Absolutely charming.
      I didn't pay for a flight to be insulted. I could do that at home for free.
      I'll be sure to tell everyone back home about you. All of them.
      Oh, is that a local custom? Rude.
      Sorry, I don't speak idiot.
      Just one star for the friendly locals.
      My husband's a lawyer back home. Keep talking.
      I've met nicer seagulls on this trip.
      And here I thought the fog was the worst thing in this city.
    `),
    J('skater', `
      Yeah okay, try landing that one.
      Whatever, dude.
      You're like, the opposite of rad.
      Bro, I've fallen on harder things than your words.
      Okay, grandpa. Go yell at a cloud.
      Cool story. Did it come with a helmet?
      You're giving security guard energy.
      I bail better than you talk.
      Rolling away now. Bye.
      That's a weak flip, man.
      You've got the balance of a shopping trolley.
      I've been chased by better than you.
      Sick burn. Not.
      That's so try-hard.
      Is this your first time insulting someone? It shows.
    `),
    J('preacher', `
      Anger is a coat that never fits.
      I forgive you. Mostly.
      Your words are wind, and I am a lighthouse.
      You shout at me, but you're arguing with yourself.
      I'll pray for you. Quietly. And maybe a little smugly.
      Every insult is a confession, friend.
      The gulls shriek louder, and I don't listen to them either.
      Bitterness is a meal you eat alone.
      You'll remember this moment one day and feel small. That's growth.
      The fog doesn't argue with the hill. It just rolls on. So shall I.
      Your heart is heavy. Your words are just the noise it makes.
      Go in peace. Or at least go.
      A loud mouth is often a lonely one.
      The river doesn't stop for a thrown stone.
      I've been mocked by kings of this street. You're a passing cloud.
    `),
  ],
};
