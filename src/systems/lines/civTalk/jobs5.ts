/** Chat and comebacks: musician, dogwalker, retail, electrician, paramedic_offduty, gymrat, bookseller, hairdresser, pilot, accountant. */
import { J, type JobLines } from './util';

export const JOBS5: JobLines = {
  smalltalk: [
    // ---- musician ----
    J('musician', `
      I play bass in three bands. None of them know about the other two.
      Gig at the club on the strip tonight. Doors at nine, we're on at midnight, home at four.
      Sound check took two hours because the drummer lost a stick. One stick. We had spares.
      I've been in the city orchestra for six years. Second violin. It's not second best, it's second.
      I practise four hours a day. My neighbours have learned the whole piece too. Against their will.
      Pay's terrible, but the free drinks are unlimited. That's not a good thing.
      Every venue in town has the same sticky floor and the same broken monitor.
      My piano teacher was eighty and smacked my fingers with a pencil. I still play like I'm scared of her.
      We recorded an album in a garage in Dogpatch. You can hear the forklift on track three.
      I've played weddings, funerals and one divorce party. The divorce party was the most fun.
      A song is just three minutes of somebody's feelings. That's all. Simple and impossible.
      I carry a cello on the metro. People look at me like I've brought a coffin on board.
      The acoustics in Central Station are incredible. Shame they don't let you play there for long.
      I write songs on napkins. My best one was on a parking ticket.
      Royalties paid me eleven dollars this year. I bought a sandwich and a coffee and felt like a star.
      The jukeboxes in the diners still have proper songs. I play the same one every time I go in.
      Tour van broke down in the middle of nowhere. We played a gig for six cows. Best crowd we've had.
      Tuning a guitar is ninety percent of playing one.
      I teach kids piano in the mornings. They're terrible. I love them.
      My fingers have calluses on calluses. Can't feel a hot pan anymore.
      Everybody wants to be a musician until the van smells like socks and the gig pays in pizza.
      I heard a busker by the metro playing my song. Badly. Best day of my year.
      Rehearsal room's a basement with no window and a fridge full of old beer. Home.
      Music is the only thing in my life I've never been bored of.
      The city sounds like a song if you stand still long enough. Traffic's the bass line.
    `),
    J('musician', `
      I dropped out of music college to tour. My mum still tells people I'm on a gap year.
      Our band has forty followers and a manager. The manager is my flatmate.
      I make beats on my laptop on the bus. People think I'm doing spreadsheets.
    `, { age: 'young' }),
    J('musician', `
      I was in a band that had a hit once. You'd know it if I hummed it. I won't hum it.
      Session player for thirty years. My bass lines are on records you've danced to. Nobody knows my name.
      My ears ring all day. Too many loud nights. Worth it.
    `, { age: ['adult', 'old'] }),
    J('musician', `
      Sound engineers always ask if I need help plugging in. I've been doing this longer than him.
      I sing jazz in a bar in Westgate. Low lights, slow songs, sad men. I love it.
    `, { sex: 'f' }),
    J('musician', `
      Drummer. That means I carry the most gear and get the least credit.
      My beard's part of the act. Without it I'm just a guy with a guitar.
    `, { sex: 'm' }),
    J('musician', `
      Heading to a gig. If you hear a saxophone from a window later, that's me. Or a cat.
      This is when musicians wake up. The city's getting ready for bed and I'm getting my coffee.
    `, { time: ['evening', 'night'] }),

    // ---- dogwalker ----
    J('dogwalker', `
      Six dogs, twelve leads tangled, one me. This is my office.
      That one's called Biscuit. He's afraid of pigeons. And leaves. And his own tail.
      I walk the dogs of the rich in Palm Crest. Their dogs have better coats than I do.
      Founders Park is the best park for dogs. The pond's got ducks. The dogs have opinions about the ducks.
      I've got treats in every pocket. Dogs follow me around like I'm famous.
      I get paid to walk dogs. Most days I think I should be paying them.
      Rain or shine, dogs have to go. I've got waterproofs for every part of me.
      Picking up after six dogs at once is a skill. A sad, practical skill.
      This little one bit a postman last week. She's mostly bark. And a bit of bite.
      Every dog has a favourite tree. I know them all. The tree on the corner is very popular.
      People stop me to pet the dogs. Nobody stops to talk to me. Fair enough.
      The big one pulls like a train. I've got biceps from him alone.
      I had a husky who howled every time an ambulance went past. Sang along to every siren.
      The canal paths are good, but this one jumps in the water every time. Every time.
      I know the dogs better than their owners do. Rex hates rain. Lady loves bins.
      Dog people are the friendliest people. Cat people just nod.
      Busy park on a Sunday. Forty dogs and forty owners pretending they're in control.
      Squirrels are the biggest problem in my life. Squirrels and wasps.
      I walk twenty kilometres a day. My step counter thinks I'm training for something.
      I had a client with a dog who only walked if you sang to it. I sang for two years.
      This one's a rescue. Shy at first. Now she won't let me go to the bathroom alone.
      I always carry a spare lead. Dogs slip out of collars like little escape artists.
      I could tell you every dog's name in this district and not one owner's.
      Mirror Lake loop with the pack is my favourite. They come home tired, I come home happy.
      Every morning I get greeted like a hero by twelve dogs. Name another job like that.
    `),
    J('dogwalker', `
      I'm doing this while I study to be a vet. Practical experience. Smelly experience.
      My friends think I don't have a real job. I've got twelve clients and no boss. Who's laughing?
    `, { age: 'young' }),
    J('dogwalker', `
      I retired early and started walking dogs. Best decision I ever made. Better than my career.
      I used to be a lawyer. Now I walk dogs. My blood pressure has never been better.
    `, { age: ['adult', 'old'] }),
    J('dogwalker', `
      People say I'm a crazy dog lady. I say I'm a professional dog lady. There's a difference.
      I get catcalled less with six dogs. Nobody whistles at a woman with a rottweiler.
    `, { sex: 'f' }),
    J('dogwalker', `
      My girlfriend says I smell like wet dog. I say thank you.
      Big guy with a tiny dog. People laugh. The tiny dog is in charge. I accept that.
    `, { sex: 'm' }),
    J('dogwalker', `
      Wet dogs. Six of them. My car's going to smell like a swamp for a week.
      This lot love the rain. Puddles are like presents to them.
    `, { weather: 'rain' }),

    // ---- retail ----
    J('retail', `
      Nine hours on my feet folding the same jumper. People unfold it. I fold it again. That's the job.
      The customer is always right. That's what they say. They have never met my customers.
      I've had someone ask if we have it in the back. We don't have a back. It's a wall.
      Black Friday is the closest thing to war I'll ever see.
      The music in the shop is the same twelve songs on a loop. I hear them in my dreams.
      Somebody returned a shirt they'd clearly worn to a wedding. Confetti in the pocket.
      I get a discount here, so I spend half my pay here. That's how they get you.
      The Crest Galleria on a Saturday is a zoo with escalators.
      I can fold a t-shirt in three seconds. It's the only useful skill I have.
      People leave clothes in the changing rooms inside out. Every one. Like a protest.
      Mannequins are the worst coworkers. They never help with the tills.
      Do you know how many times a day I say anything I can help you with? Me neither. Hundreds.
      A woman asked for a size that doesn't exist. Then got angry that it doesn't exist.
      My manager says smile more. I'm smiling. This is my smile.
      I can spot a shoplifter from the door. It's the coat. Always the big coat on a warm day.
      Christmas starts in September in retail. Tinsel in September. Every year.
      I've been standing so long my feet are numb. Is that normal? It's normal here.
      You get regulars. There's a guy who comes in every Thursday to look at the same jacket. Never buys it.
      Closing time, someone always runs in with one minute left. Every night.
      The best part of my day is fixing the shelves when the store's empty. It's like meditation.
      I've been asked where the toilets are about a thousand times this week. We don't have toilets.
      The security tags are my nemesis. I forget one, someone beeps at the door, everyone stares.
      Retail teaches you patience. It also teaches you rage. Mostly patience.
      I like it when a kid finds something they love. Their face lights up. That's nice.
      I've got a name badge with my name spelled wrong. They ran out of the letter I needed.
    `),
    J('retail', `
      My first job. I'm learning the till and how to say sorry for things I didn't do.
      Weekend job while I'm at college. The staff discount is the only thing keeping me in clothes.
    `, { age: 'young' }),
    J('retail', `
      Twenty years in shops. I can tell your size from the doorway.
      I used to manage a department store. It closed. Now I work on the shop floor of a smaller one. Life.
    `, { age: ['adult', 'old'] }),
    J('retail', `
      Men always ask me if my manager's around. She's right there. She's also a woman.
      I work in shoes. I've seen every foot in the city. I know things.
    `, { sex: 'f' }),
    J('retail', `
      They put me on the stockroom because I can lift the boxes. I'd rather be on the tills, honestly.
      Men's department. Nobody browses. They come in, panic, buy the first shirt and run.
    `, { sex: 'm' }),

    // ---- electrician ----
    J('electrician', `
      Flicker in your lights? That's not a ghost. It's a loose wire. Call someone like me.
      Old houses in the Heights have wiring that looks like spaghetti and acts like a firework.
      Never touch the blue and brown at the same time. That's the whole lesson. Everything else is detail.
      I've been shocked so many times I can tell the voltage by the way my teeth feel.
      Landlords in this city love a cheap fix. Then they call me at midnight when it sparks.
      Neon signs are a nightmare to repair. Gorgeous, but a nightmare.
      Every streetlight on the avenues has a box at the bottom. I've opened about half of them.
      The traffic signals are a whole other trade. I'm glad I don't do those. Too much shouting.
      I carried a ladder through Lantern Row once and knocked a lantern. I've been back to apologise four times.
      People put extension leads into extension leads. That's how houses burn down.
      A building with no power is so quiet. You only notice the hum when it's gone.
      I rewired a whole club on the strip. They wanted the lights to pulse. Now it pulses. Forever.
      My tester screwdriver is the most important tool I own. I'd sleep with it if I could.
      The wind gets in the overhead lines and makes them sing. I love that sound.
      Electricity doesn't care how important you are. It goes where it wants.
      I wear rubber boots to the shops out of habit.
      Some jobs I finish and the client asks, what did you do? It works now. That's what I did.
      Smart homes are fine until the internet goes down and your toaster won't talk to you.
      I've found mouse nests in fuse boxes. The mice always look so surprised.
      Sockets in a bathroom? Never. Unless you want to see heaven early.
      The office towers downtown have a whole floor just for cables. It's like a jungle in there.
      A blown fuse is just the house telling you to slow down.
      Brown is live. Blue is neutral. Green and yellow is the only thing between you and a bad day.
      Rain gets into outside sockets and everyone acts surprised.
      Best part of the job is flicking the switch at the end and the lights come on. Every time.
    `),
    J('electrician', `
      Second year apprentice. I'm allowed to touch the wires now. Only the dead ones.
      I tell people I'm an electrician and they say ooh, sparky. Never gets old. Okay, it got old.
    `, { age: 'young' }),
    J('electrician', `
      Thirty years in the trade. I've still got all my fingers and most of my eyebrows.
      They keep changing the regulations. I keep doing it properly anyway.
    `, { age: ['adult', 'old'] }),
    J('electrician', `
      Clients ask if my husband taught me. No. I taught my husband. He still gets it wrong.
      Women electricians are rare. I've got a waiting list longer than my ladder.
    `, { sex: 'f' }),
    J('electrician', `
      My van's got more cable in it than a phone exchange. My wife says it's like a nest.
      I can wire a house blindfolded. I still can't set up my mum's television.
    `, { sex: 'm' }),

    // ---- paramedic_offduty ----
    J('paramedic_offduty', `
      Day off. I'm trying very hard not to look at everyone's breathing.
      I ride the ambulance on Wend General's crew. Saturday nights are a circus with sirens.
      If someone goes down in front of you, call it in, then talk to them. Just keep talking.
      I've done chest compressions on a pavement in the rain at three in the morning. You remember every one.
      I can't watch medical dramas. I just shout at the television about tourniquets.
      People think it's all blue lights. It's mostly old folks who've fallen and need a cuppa and a lift.
      I'm off today, but I've still got gloves in my coat. Can't help it.
      Wear a helmet on the bikes. Wear a seatbelt. Don't stand on car roofs. I've seen it all.
      The ambulances come to people lying hurt in the street. Fast. Don't move them unless there's fire.
      Our crew's got a kettle in the station that's the only thing that's always on.
      I've delivered two babies in the back of a van. Both healthy. I was less so afterwards.
      Days off I go to the lake and sit. Just sit. No pagers, no sirens.
      People thank you sometimes, weeks later. A card at the station. Those cards go on the wall.
      Every motorbike I see I think, please, slow down.
      I know every hospital entrance in the city. And every shortcut to them.
      Gunshot wounds are never like the films. Nobody's making speeches.
      We get to people who've been lying there a while sometimes. Quick call makes all the difference.
      My partner on the crew does crosswords between calls. She finishes them faster than me.
      The siren's in my head even on days off. I hear it in the shower.
      I sleep like a dead man after nights. Sorry. Work joke.
      People think we're the police. We're not. We don't care what you did. We care if you're breathing.
      I've seen what a car crash at speed does. Please drive like your gran's in the back seat.
      I carry a little first aid kit everywhere. Plasters, bandages, chocolate. The chocolate is for me.
      You'd be amazed how many people walk away from things that should've killed them.
      The fire crews and us look after each other. Same shifts, same mess, same coffee.
    `),
    J('paramedic_offduty', `
      Two years on the job and I've already seen more than my parents have in their lives.
      My mates call me when they're drunk and something hurts. I'm not their free doctor. I still answer.
    `, { age: 'young' }),
    J('paramedic_offduty', `
      Twenty-two years on the ambulances. My back's held together by tape and stubbornness.
      I've trained half the new crews in the city. Some of them still call me sir.
    `, { age: ['adult', 'old'] }),
    J('paramedic_offduty', `
      Patients ask where the real paramedic is. I'm here, darling. I'm the real paramedic.
      I've carried men twice my size down four flights of stairs. My arms are terrifying.
    `, { sex: 'f' }),
    J('paramedic_offduty', `
      People look at me like I'm the one who'll carry them. Yes. I'm the one who'll carry them.
      I've cried in the ambulance after a bad call. Lots of us do. Nobody talks about it.
    `, { sex: 'm' }),
    J('paramedic_offduty', `
      Off nights. My body thinks it's lunchtime. My eyes think it's bedtime.
      Just finished. I'm going home to sleep through the morning and eat breakfast at five.
    `, { time: 'morning' }),

    // ---- gymrat ----
    J('gymrat', `
      Leg day. That's why I'm walking like this. Don't laugh.
      I eat six meals a day. Chicken, rice, broccoli. Chicken, rice, broccoli. You get the idea.
      My gym's open all night. I go at three in the morning. No queue for the squat rack.
      Protein shake for breakfast, lunch and dessert. I've forgotten what food tastes like.
      I lift because I like it. Also because the mirror there is very flattering.
      The guy who doesn't put his weights back is the worst person in the city. I'd testify.
      I've got a gym bag, a spare gym bag and a gym bag for my gym bags.
      I did a hundred push-ups this morning. My arms are now decorative.
      People ask how much I bench. Nobody asks how much I sleep. Eight hours. That's the secret.
      Rest days are hard. I just sit at home feeling my muscles shrink.
      I carry a gallon of water everywhere. Hydration is a lifestyle.
      The hills in this city are free cardio. Walk up Nob Heights twice and skip the treadmill.
      My best friend is my spotter. We've been through a lot. Mostly bench press.
      I've counted every calorie I ate this year. All of them. Ask me about Tuesday.
      I train in a garage gym in Dogpatch. Old metal, loud music, no mirrors. Just iron.
      People think gym people are mean. We're nice. We just look like we're angry at furniture.
      I tried yoga once. Hardest thing I've ever done. I couldn't touch my own knees.
      Good form beats heavy weight every time. Tell that to the guys grunting in the corner.
      I've worn the same gym shirt for every personal best. It's not lucky. It's science.
      Every January the gym fills up. Every February it's back to the regulars.
      I've got stretch marks on my shoulders. Badges of honour.
      I bought a fitness watch. Now it tells me I'm not doing enough. Rude.
      Chicken breast is a personality at this point.
      Sleep, eat, lift, repeat. And sometimes go outside.
      The real gains are the friends you make at the water fountain.
    `),
    J('gymrat', `
      I'm bulking. That means I eat everything in sight and call it science.
      I'm doing personal training qualifications. Soon I'll be the one yelling one more.
    `, { age: 'young' }),
    J('gymrat', `
      Fifty-five and I deadlift more than my son. He's twenty. He's furious.
      I started lifting at forty after my doctor gave me a talking to. Best talking to I ever got.
    `, { age: ['adult', 'old'] }),
    J('gymrat', `
      Men at the gym try to correct my form. I've won competitions. Sit down, Kevin.
      I lift heavy and wear pink. Both of those upset someone at the gym every single day.
    `, { sex: 'f' }),
    J('gymrat', `
      My shirts are all one size too small. That's on purpose. Don't tell anyone.
      I've got a protein shaker in my car, my bag and my desk. I'm prepared for any emergency.
    `, { sex: 'm' }),

    // ---- bookseller ----
    J('bookseller', `
      My shop has books stacked to the ceiling and a cat who sleeps on the poetry. Don't wake her.
      People come in, take a photo of a book and buy it online. I can see you doing it.
      Every secondhand book has a story inside the story. Tickets, letters, a pressed flower.
      I found a hundred-dollar note in an old cookbook. Used it to buy more cookbooks.
      The best books are on the bottom shelf. Nobody bends down anymore.
      The rain is good for business. People come in to stay dry and leave with a novel.
      A regular comes in every week and reads one chapter of the same book. He never buys it. I let him.
      I've read about a third of the books in my shop. The other two thirds stare at me.
      Kids' section is my favourite. They sit on the floor and read out loud to each other.
      Book signings bring people out. Last one was a man who wrote about pigeons. Packed.
      The smell of old paper is the best smell in the world. Don't argue with me.
      I can find any book in my shop in under a minute. The system is in my head. Nobody else understands it.
      A woman returned a book because the ending upset her. I gave her a happier one.
      I keep a shelf for local authors. Somebody's always writing about the fog.
      The canal houses have the best bookshops. Narrow, tall and leaning, just like the books.
      Every book I sell, I tell the buyer one thing I liked about it. Sometimes I make it up.
      I've got a reading chair by the window. It's not for sale. I've been asked forty times.
      People are always looking for a book with a blue cover they read as a child. I usually find it.
      Poetry doesn't sell. I stock it anyway. Somebody has to.
      I don't do discounts. I do recommendations. They're worth more.
      There's a book in the window I won't sell. It's my favourite. I just like it to be seen.
      Rainy Saturday afternoons are perfect. Shop full of damp, quiet people. Heaven.
      The city's history section sells to tourists and old men who want to correct it.
      I bought a whole library from an estate last week. Three thousand books. One van. My back.
      You can tell a lot about a person from what they read on the metro. Mostly that they're tired.
    `),
    J('bookseller', `
      I work in a bookshop and want to write my own. Everybody in a bookshop wants to write their own.
      My friends think I'm old-fashioned. They also borrow books from me and never return them.
    `, { age: 'young' }),
    J('bookseller', `
      I've had this shop thirty years. Rent's tripled. Readers haven't. I stay out of stubbornness.
      I remember when people queued round the block for a new novel. Then they queued for phones.
    `, { age: ['adult', 'old'] }),
    J('bookseller', `
      I run the shop with my wife. She does the accounts, I do the talking. The cat does the rest.
      Men ask me for war books, women ask me for war books. Everyone loves a war book. I don't know why.
    `, { sex: 'm' }),
    J('bookseller', `
      I started the shop after my divorce. Best partner I ever had is a bookshelf.
      I run a book club on Thursdays. Eight women, one man, and a lot of wine.
    `, { sex: 'f' }),
    J('bookseller', `
      Rain's my best salesman. Everyone ducks in and nobody wants to leave.
      Wet coats and the smell of old paper. My favourite kind of afternoon.
    `, { weather: 'rain' }),

    // ---- hairdresser ----
    J('hairdresser', `
      I've cut hair for twenty minutes and heard someone's whole life story. Every chair's a confessional.
      Everybody wants a trim and then shows me a photo of a completely different person.
      Fringe emergencies are real. People cut their own and then come running.
      I can tell what a man's going through by his hair. Long and messy means breakup.
      Wedding season is chaos. Brides, mothers of brides, bridesmaids. Forty updos in one day.
      My scissors cost more than my rent. That's not a joke. They're very good scissors.
      People get nervous in the chair. It's just hair. It grows. I always say that.
      The fog in this city does terrible things to curls. I'm constantly fighting the weather.
      I know who's dating who in this whole district. Gossip's free with every cut.
      I've got a regular who's been coming every three weeks for nineteen years. Same cut.
      Somebody walked in and asked for the cut from a film. I hadn't seen it. I did my best. They loved it.
      My hands smell like shampoo permanently. I've stopped noticing.
      Hair colour is chemistry with feelings. Get it wrong and someone cries. Usually me.
      I give a free head massage with every wash. That's why they come back.
      My feet hurt by lunch. My back hurts by tea. My heart's fine.
      The salon radio plays all day. I know every song from the last ten years and none from before.
      I've cut the hair of judges, gang lads and a famous actor. Same chair, same towel.
      Kids' first haircuts are the best. Tears, a lollipop, a lock of hair in an envelope.
      I've seen people walk in miserable and walk out like they own the street. That's the job.
      A good cut takes forty minutes. A great one takes a conversation.
      Half the hair on the salon floor is from one woman with a lot of hair. Every Thursday.
      People say I'm a therapist with scissors. I charge less.
      I once dyed someone's hair green by mistake. They loved it. Now it's their thing.
      Never let your friend cut your hair after a breakup. Come to me. I'll say no to the bad idea.
      The disguise kit from the corner shop? Bit of dye and a hat. I could do it better, but it works.
    `),
    J('hairdresser', `
      I'm a junior stylist. I do the washing and sweeping. One day I'll do the cutting.
      I cut my friends' hair in my kitchen for practice. They pay me in pizza.
    `, { age: 'young' }),
    J('hairdresser', `
      Thirty-five years with scissors. I've cut three generations of the same family.
      My old clients are dying off. My new clients want shapes shaved into their heads. Fine.
    `, { age: ['adult', 'old'] }),
    J('hairdresser', `
      I own my salon. Six chairs, all women, and the best gossip on the street.
      I do my own hair last thing every night. It always looks the worst in the shop.
    `, { sex: 'f' }),
    J('hairdresser', `
      Barber. Clippers, hot towels and a cut-throat razor. Old school, every chair.
      My barbershop is where men talk about their feelings. Very quietly. Under the clippers.
    `, { sex: 'm' }),

    // ---- pilot ----
    J('pilot', `
      I flew in from the coast this morning. I've had breakfast in three time zones.
      The fog here makes landings interesting. And by interesting I mean my palms sweat.
      Everyone claps when we land. I appreciate it. Please stop. It's my job.
      Turbulence is just the sky being bumpy. Like a road. Please stop gripping the armrests.
      I've seen the city from above every week for ten years. It looks like a circuit board at night.
      Hotel rooms all look the same. I wake up and have to check the window to know where I am.
      The coffee in the cockpit is the worst coffee in the world. I drink four of them.
      I've got a list of airport sandwiches ranked by country. I'm a man of culture.
      Seagulls are the most dangerous thing near an airport. More than storms.
      Jet lag is like a hangover without the fun part.
      I fly helicopters on the weekend. Tours over the bay. The tourists never look at the view, just their phones.
      The police helicopter flies low over the city at night. Those pilots are good. Very good.
      People ask if I'm scared of flying. Only as a passenger.
      My uniform's had more compliments than I have.
      Sunrise from thirty thousand feet. Never gets old. Never.
      I land on the same runway two hundred times a year. Every time I'm still a little proud.
      Fog delays, wind delays, bird delays. Sometimes delays because of other delays.
      Every pilot has a story about a passenger. Mine was a man who tried to bring a live goose.
      Being a pilot is ninety-nine percent boredom and one percent pure focus.
      I've flown over the army base. They don't like it. You get a phone call.
      I count the boats in the bay from the air. There are always more than you think.
      I spend half my life in a seat that doesn't recline. The pilot's seat. Funny that.
      Weather's my whole life. I check the forecast more than my messages.
      I always wanted to fly. Since I was five. I'm one of the lucky ones who got there.
      You learn to be calm. The calmer you are, the calmer the plane is. Or it feels that way.
    `),
    J('pilot', `
      I'm a first officer. Means I do the landings when the captain feels generous.
      I'm still paying off flight school. It cost more than a house. Worth it. Ask me again next year.
    `, { age: 'young' }),
    J('pilot', `
      Thirty years flying. My first plane had a radio and a prayer. Now it's all screens.
      Mandatory retirement in five years. I'll fly gliders. They can't make me land those.
    `, { age: ['adult', 'old'] }),
    J('pilot', `
      Passengers see me in the cockpit and ask for a coffee. I'm the captain. I make the announcements.
      I'm the only woman captain at my airline's base. The little girls on board ask for pictures. I always say yes.
    `, { sex: 'f' }),
    J('pilot', `
      My wife says I talk like an announcement. Ladies and gentlemen, dinner is served.
      I've got sunglasses for every kind of sky. Don't laugh. It's professional.
    `, { sex: 'm' }),
    J('pilot', `
      Fog like this, half the flights are grounded. I've got a free day and nowhere to go.
      The fog's sitting right on the bay. Nobody's landing in this. Not even the gulls.
    `, { weather: 'fog' }),

    // ---- accountant ----
    J('accountant', `
      Tax season. I've had nine hours of sleep this week. In total.
      Everyone thinks accounting is boring. They're right. But it's the boring that keeps you out of prison.
      I can add up a column of numbers faster than a calculator. Useless at parties.
      People hand me a shoebox of receipts and say it's all there. It's never all there.
      Spreadsheets are the most beautiful thing in the world. Clean columns, honest numbers.
      My clients are mostly small shops. Good people, terrible bookkeeping.
      I know what everyone earns on this street. I'll never tell. Professional silence.
      Round numbers make me suspicious. Nothing in life is round.
      Somebody tried to claim their dog as a business expense. A guard dog, they said. It's a poodle.
      I use a pencil for everything. You can rub a pencil out. You can't rub out a pen.
      Cash businesses are the hardest. Every till has a story the books don't tell.
      I file my own taxes on the first day it's allowed. I'm that person.
      I've found a hundred thousand dollars of mistakes in a single file. Wrong way round, of course.
      The best accountants are a little bit paranoid. I check my own maths three times.
      Clients ask me if something's legal. I say it's legal until someone looks.
      I dream in spreadsheets. Last night a cell wouldn't balance and I woke up sweating.
      People spend all year ignoring their money and then panic in one week. Every year.
      The Financial District is full of people like me. Grey suits, sensible shoes, a lot of coffee.
      I calculate the tip in my head before the bill arrives. Twenty percent, rounded up. Always.
      My idea of fun is a good audit. I know. I know.
      There's a calculator on my desk that's older than my car. It's never wrong.
      Money tells the truth. People don't. That's why I like money.
      I get invited to parties so people can ask me about their taxes. I go for the snacks.
      I keep receipts for everything. Even this conversation. Mentally.
      A balanced book is a beautiful thing. Like a sunset. A boring sunset.
    `),
    J('accountant', `
      Junior accountant. I'm learning the job by doing everything twice and checking it three times.
      I'm studying for my final exams. Every weekend is a weekend of tax law and coffee.
    `, { age: 'young' }),
    J('accountant', `
      I've done the same clients' books for twenty-five years. I've seen their businesses grow up like children.
      Retirement's in six years. I've calculated it to the day. Obviously.
    `, { age: ['adult', 'old'] }),
    J('accountant', `
      People think I'm the secretary at my own firm. I own the firm.
      My husband handed me his receipts in a carrier bag. Married twenty years and I still nearly left him.
    `, { sex: 'f' }),
    J('accountant', `
      My idea of a wild weekend is reorganising my filing cabinet. My wife has accepted this.
      I wear a cardigan and I'm proud of it. Warm and sensible. Like a good pension.
    `, { sex: 'm' }),
  ],

  retort: [
    J('musician', `
      I've been heckled by drunks with perfect pitch.
      You're off key, mate.
      I'll write a song about you. B side.
      Thanks. That's going in the next album.
      You've got no rhythm, in life or anything else.
      I've played to tougher crowds in emptier rooms.
      Your words are a wrong note.
      Bit flat, that one.
      I'd tune you, but you're beyond help.
      Go clap on the one and three.
      I've had sound engineers ruder than you.
      You're a bad cover version of a person.
      I'll turn you down in the mix.
      That's not a burn, that's feedback.
      I'll play you out. Exit music.
    `),
    J('dogwalker', `
      My dogs have better manners than you.
      I'd set the pack on you, but they're too nice.
      You're barking up the wrong tree.
      Even the chihuahua's not scared of you.
      I pick up worse than you every morning.
      Down. Stay. Good boy.
      You need a lead and a muzzle.
      My poodle's got more brains than you.
      Go chase your tail.
      I've been bitten by things scarier than you.
      Sit. Now walk away.
      The dogs are judging you. So am I.
      You're the reason I like dogs more than people.
      Heel. Actually, just leave.
      Who's a rude boy? You are. Yes you are.
    `),
    J('retail', `
      Can I help you find the exit?
      Sorry, we don't stock manners in your size.
      I'll get my manager. She's scarier than me.
      I deal with worse every Saturday.
      No refunds on attitude.
      I've folded tantrums tidier than you.
      That's not in stock.
      You've got the manners of a sale rail.
      Have a nice day. Somewhere else.
      Thanks for shopping with us. Please don't come back.
      I get paid minimum wage to ignore people like you.
      I'll put you back on the shelf with the rest of the returns.
      I've had customers throw shoes at me. You're nothing.
      Sorry, I'm on my break.
      Next customer, please.
    `),
    J('electrician', `
      You're a bit short-circuited, aren't you?
      Not the brightest bulb, mate.
      I've been shocked by worse.
      All sparks, no current.
      Your wiring's crossed somewhere.
      I'll earth you in a minute.
      Dim. Very dim.
      You've blown a fuse, pal.
      Your lights are on, nobody's home.
      I'd switch you off if I could.
      You're a dodgy extension lead in human form.
      I've handled live wires scarier than you.
      Low voltage, you.
      Go and stick a fork in a toaster.
      You're not even worth the call-out.
    `),
    J('paramedic_offduty', `
      I've been punched by drunks I was saving. You're not scaring me.
      Calm down. Breathe. Your face is going red.
      I've had worse said to me in the back of an ambulance.
      I'll still help you when you fall over. That's how good I am.
      Is that your head injury talking?
      I've scraped worse off the road.
      Off duty, mate. Insults are free, treatment isn't.
      You'll need me one day. I'll remember.
      Go on, keep shouting. Your blood pressure's my business.
      Tell it to the triage nurse.
      I've been vomited on by nicer people.
      That's a code brown of an insult.
      I'd check your pulse, but I don't think there's a heart.
      I've done twelve-hour shifts with worse company.
      Seen tougher on a Saturday at two in the morning.
    `),
    J('gymrat', `
      I lift more than your whole personality.
      You want to spot me? No? Then shut it.
      Skip a few insults and hit the gym.
      You're a warm-up set, mate.
      I'd bench you, but you're too light.
      Leg day's tomorrow. You're not.
      That's a protein-deficient comeback.
      I've had cramps tougher than you.
      Do you even lift? No. Obviously.
      You're all mouth and no muscle.
      I eat guys like you with rice and broccoli.
      My shaker cup has more going on than you.
      One more rep and I'd have ignored you.
      Go hit the treadmill. Run away.
      You're not even worth a rest day.
    `),
    J('bookseller', `
      I've read more interesting villains.
      That's a cliché, and not a good one.
      You're a bad first draft.
      Your plot's thin, friend.
      I'd shelve you under fiction. Bad fiction.
      I've had better insults from a dictionary.
      Go and read a book. Any book.
      That line needs editing.
      You're the dull chapter everyone skips.
      Even the cat's not impressed.
      You're out of print. And out of date.
      I'll put you in the bargain bin.
      Your vocabulary needs work.
      I've had pages with more character.
      The end. Close the book on yourself.
    `),
    J('hairdresser', `
      Your haircut's insulting enough, love.
      Who does your hair? Because they hate you.
      I've had nicer things on my salon floor.
      I'll take a little off the top of your ego.
      Split ends, split personality.
      You need a cut and an attitude adjustment.
      I've heard worse in the chair after a bad dye job.
      Bless. Somebody needs a conditioner.
      That's a bad look on you. Like that fringe.
      I wouldn't touch your hair with a long comb.
      You're a cowlick, mate.
      I'd give you a trim, but I'd charge extra for the mouth.
      Go and wash your hair. And your mouth.
      I've seen better manners on a hairball.
      Next chair's free. Go and sit in it.
    `),
    J('pilot', `
      I've flown through storms scarier than you.
      This is your captain speaking. Go away.
      Turbulence. Just turbulence. It'll pass.
      Please return to your seat.
      You'd be a nightmare passenger.
      I've had geese with better manners.
      Cleared for departure. Off you go.
      That's a hard landing for you, pal.
      I'll divert around you.
      You're below my cruising altitude.
      Bumpy air ahead. Fasten your mouth.
      Emergency exits are behind you. Use them.
      I've had air traffic control be ruder.
      You're grounded. Indefinitely.
      Mayday, mayday. Idiot on the pavement.
    `),
    J('accountant', `
      Your argument doesn't add up.
      I've audited people scarier than you.
      That's a rounding error of an insult.
      You're a liability.
      Negative value, mate.
      Not worth the paper, pal.
      I'll write you off as a loss.
      Your sums are wrong.
      I've seen spreadsheets with more personality. And I love spreadsheets.
      You're in deficit. Emotionally.
      That doesn't balance, does it?
      I'd tax you for that.
      Your ledger's a mess.
      I'll file you under miscellaneous.
      Bottom line? You're an idiot.
    `),
  ],
};
