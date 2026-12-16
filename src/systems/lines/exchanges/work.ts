/**
 * People at work: coworkers by job, shop counters, officers on patrol, gang corners.
 * All lines original to this game.
 */
import type { Exchange, Job } from '../types';
import { talk, type Turns } from './helpers';

const same = (job: Job, convs: Turns[]): Exchange[] => talk({ job }, { job }, convs);

export const COWORKERS: Exchange[] = [
  ...same('nurse', [
    ["Bed nine's pressed the call button eleven times.", "What does he want?", "To tell me the soup is cold. Every time."],
    ["Are you on nights next week?", "All week. I've forgotten what my flat looks like in daylight."],
    ["Did the new doctor sign off on the charts?", "He signed them in the wrong box. Again.", "I'll fix it. I always fix it."],
    ["Who brought the cake to the break room?", "Family of the man in room four. Grateful.", "Grateful cake is the best cake."],
  ]),
  ...same('construction', [
    ["Crane's down again.", "Wind?", "Driver's hungover.", "Same thing round here."],
    ["Foreman wants the slab poured by Friday.", "In this weather?", "He says the rain is a state of mind."],
    ["Who left the radio on the scaffold?", "Kev. He likes the plants to hear music.", "There are no plants. It's concrete."],
  ]),
  ...same('barista', [
    ["Table six sent back the flat white.", "What was wrong with it?", "Too flat."],
    ["Did you do the milk order?", "I ordered oat. And oat. And more oat.", "Nobody drinks cow anymore."],
    ["The regular with the laptop is back.", "Water and six hours?", "Water and seven today. He's on a roll."],
  ]),
  ...same('chef', [
    ["Who put salt in the sugar tub?", "Not me.", "Then the custard is about to get interesting."],
    ["Table twelve wants the fish without the fish.", "So, a plate of sauce?", "Charge them for it."],
    ["We're out of lemons.", "How are we out of lemons? We're a fish restaurant."],
  ]),
  ...same('courier', [
    ["How many drops left?", "Thirty one. The app says I'm behind.", "The app says everyone's behind."],
    ["Got bitten by a dog in Palm Crest.", "Big one?", "Tiny. Wearing a jumper. Furious."],
    ["Someone ordered a single banana to the fourth floor.", "No lift?", "No lift, no tip, one banana."],
  ]),
  ...same('office', [
    ["Is the meeting still at three?", "It's been moved to three fifteen, then three thirty.", "So it's cancelled.", "Basically."],
    ["Who keeps stealing my stapler?", "Accounting. Always accounting."],
    ["Did you get the email?", "Which one? There were forty.", "The one that said ignore the last email."],
  ]),
  ...same('banker', [
    ["The vault timer's playing up again.", "Did you call the technician?", "He said turn it off and on. It's a vault."],
    ["Manager wants us smiling more at the counter.", "I'll smile when they fix the heating."],
    ["Another customer asked for a loan to buy a boat.", "Did he have a job?", "He had a hat that said captain."],
  ]),
  ...same('doctor', [
    ["Your patient in four is asking for you.", "Urgent?", "He wants to show you a mole. On his back. Again."],
    ["I haven't eaten since yesterday.", "There's a vending machine.", "I said eaten. Not survived."],
  ]),
  ...same('cabbie', [
    ["Anyone going to the airport today?", "Nobody. Just short hops and drunk people.", "Short hops don't pay the diesel."],
    ["The new one way system's a joke.", "I went round the same block three times with a fare.", "Did he notice?", "He did on the third."],
  ]),
  ...same('bartender', [
    ["Table by the window wants a cocktail that isn't on the menu.", "Make them something blue. They always want something blue."],
    ["Who's cleaning the glasses tonight?", "You. I did it last night and I'm still wrinkled."],
  ]),
  ...same('teacher', [
    ["Year nine set the fire alarm off again.", "Deliberately?", "Toast. Apparently. In a science lab."],
    ["How was parents evening?", "One dad argued about a B. For forty minutes.", "Was it a fair B?", "It was a generous B."],
  ]),
  ...same('tech', [
    ["Production's down.", "Since when, exactly?", "Since you pushed on a Friday."],
    ["The new manager wants daily standups.", "We already have daily standups.", "Now we need standups about the standups."],
  ]),
  ...same('lawyer', [
    ["Your client just waved at the judge.", "He thinks they're friends now.", "They're not."],
    ["Settlement or trial?", "Settlement. I have a holiday booked."],
  ]),
  ...same('security', [
    ["Anything on the cameras?", "A fox. Twice. Same fox, I think.", "Write it up."],
    ["Who's on the door tonight?", "You and me and that stool with the wobbly leg."],
  ]),
  ...same('mechanic', [
    ["Customer says his car makes a noise.", "What noise?", "He did an impression. I think it's the gearbox. Or a duck."],
    ["Where's the big socket set?", "Ray took it home.", "Ray always takes it home."],
  ]),
  ...same('retail', [
    ["A woman tried to return a dress she clearly wore to a wedding.", "Confetti in the pocket?", "Confetti and a speech."],
    ["Who folded these jumpers?", "Me.", "They look like they've been in a fight."],
  ]),
  ...same('cleaner', [
    ["Third floor's a disaster.", "Birthday party?", "Birthday party for a man who loves glitter."],
    ["They want the lobby mopped twice a night now.", "Same pay?", "Same pay, twice the floor."],
  ]),
  ...same('journalist', [
    ["Editor wants the chase story by six.", "Do we have a picture?", "Blurry one off a bus. It's very dramatic and very blurry."],
    ["Did the police give a statement?", "They said they're following leads. Which means nothing."],
  ]),
  ...same('electrician', [
    ["Who wired this?", "Previous owner. Himself. With a book.", "I can tell."],
    ["Mind that one. It's live.", "They're all live till you've checked twice."],
  ]),
  ...same('plumber', [
    ["Lady in flat three flushed a whole lettuce.", "Why would anyone do that?", "She said it went off."],
  ]),
  ...same('hairdresser', [
    ["Your two o'clock wants it like the picture.", "The picture's a horse.", "A very glossy horse."],
  ]),
  ...same('realtor', [
    ["How many viewings on the canal house?", "Twelve. Eleven said it was damp.", "And the twelfth?", "Wanted it for a boat."],
  ]),
  ...same('accountant', [
    ["Client brought his receipts in a shoe box.", "Organised?", "Wet. It's a wet shoe box."],
  ]),
  ...same('fisher', [
    ["Anything biting?", "My hands, from the cold.", "Nothing then."],
    ["Saw a seal take my last catch.", "Right off the line?", "Right off the line. Looked me in the eye and everything."],
  ]),
  ...same('sailor', [
    ["Captain wants the deck scrubbed before we sail.", "We sail in an hour.", "So scrub fast."],
  ]),
  ...same('gardener', [
    ["The hedges on the villa road grew a foot this week.", "Rain does that.", "Rain and that fertiliser the owner keeps buying."],
  ]),
  ...same('paramedic_offduty', [
    ["Day off and I still check every person who coughs.", "Occupational hazard. I counted a man's breaths on the bus."],
  ]),
];

export const CLERK_CUSTOMER: Exchange[] = [
  ...talk(undefined, { role: 'clerk', shop: 'store' }, [
    ["Do you have any more of the cheap bread?", "Whatever's on the shelf is all we've got.", "The shelf is empty.", "Then that's all we've got."],
    ["Can I pay with this?", "That's a coupon from a different shop.", "It's still money.", "It's still not."],
    ["Where do you keep the batteries?", "Behind the counter. People kept pocketing them."],
    ["Is this milk in date?", "Until tomorrow.", "It smells like yesterday."],
    ["Just these, please.", "Bag?", "No thanks, I've got hands.", "Good. Bags are extra now."],
    ["Have you got change for the meter?", "I can do two coins. That's my limit."],
    ["Why's the price different on the shelf?", "Shelf's out of date. The till's always right.", "Convenient."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'diner' }, [
    ["Coffee, please. Black.", "Refills are free. Don't make me regret saying that."],
    ["Is the pie fresh?", "It was fresh yesterday. It's still pie."],
    ["Could I get the eggs a bit softer this time?", "I'll tell the cook. He won't listen, but I'll tell him."],
    ["Can I sit anywhere?", "Anywhere except the booth by the jukebox. That's Earl's.", "Who's Earl?", "Earl is Earl."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'gunstore' }, [
    ["Just looking.", "Looking's free. Touching the glass isn't, I've just cleaned it."],
    ["What's good for home defence?", "A good lock and a big dog. Then we talk."],
    ["Do you do lessons?", "Range out back on Sundays. Ear protection is not optional."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'boutique' }, [
    ["Does this come in a medium?", "It comes in what's on the rail. It's that kind of shop."],
    ["How does this look?", "Honestly?", "Honestly.", "It looks like it's wearing you."],
    ["Is this the sale rack?", "This is the we're never selling these rack. Same thing."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'tackle' }, [
    ["What are they biting on today?", "Worms. They're always biting on worms. Lures are for show."],
    ["Is the pier good this time of year?", "If you like seagulls stealing your bait, it's great."],
    ["How long do these worms last?", "Keep them cool and talk to them nicely. A week."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'pawn' }, [
    ["What'll you give me for this watch?", "Ten.", "It's gold.", "It's gold coloured. Ten."],
    ["Where did that guitar come from?", "From a man who needed money more than music."],
    ["Do you buy old phones?", "I buy everything. I just don't pay much for it."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'fishmarket' }, [
    ["Is the cod local?", "Local to the sea, yes."],
    ["How much for the crab?", "Alive or not alive?", "Not alive, please.", "Give me a minute then."],
    ["What would you cook tonight?", "The mackerel. Hot pan, lemon, nothing fancy."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'bank' }, [
    ["I'd like to make a withdrawal.", "Do you have your card?", "I have a very honest face.", "The card, please."],
    ["Why is there a fee for this?", "There's a fee for everything. There's a fee for asking about the fee."],
    ["Is the manager in?", "He's in a meeting.", "When's he out?", "He's always in a meeting."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'dealership' }, [
    ["What's the mileage on the blue one?", "Very low. Very, very low.", "Is that a number?", "It's a feeling."],
    ["Can I test drive it?", "Licence and a promise you won't go near the docks."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'club' }, [
    ["Two of whatever's cheapest.", "That would be water.", "Two waters, then. Wild night."],
    ["Can you turn the music down a bit?", "It's a club, friend.", "I'm aware. I'm old, not deaf. Yet."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'hospital' }, [
    ["How long's the wait?", "Are you bleeding?", "No.", "Then three hours. Take a seat."],
    ["I'm here to see my dad. Room twelve.", "Second floor. Visiting ends at eight. Strictly."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'bodyshop' }, [
    ["Can you get this dent out by Friday?", "How did you get it?", "A bollard jumped out at me.", "They do that."],
    ["What colours have you got?", "Any colour you like as long as you pay first."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'store' }, [
    ["Is it always this cold in here?", "The fridges win. We just work around them."],
    ["Have you got any of those scratch cards?", "Behind me. Nobody's won more than a dollar this month."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'diner' }, [
    ["What's the soup today?", "Same as yesterday. The board just says today."],
    ["Can I get a booth?", "You can get the booth with the wobbly table or wait twenty minutes.", "Wobbly is fine."],
  ]),
  ...talk(undefined, { role: 'clerk', shop: 'tackle' }, [
    ["Is the lake any good for catfish?", "At night, with a big smelly bait. Bring a torch and patience."],
  ]),
];

export const COPS: Exchange[] = talk({ role: 'cop' }, { role: 'cop' }, [
  ["Coffee?", "Third one today.", "So, yes?", "Obviously yes."],
  ["Sarge wants the reports in before end of shift.", "I haven't started mine.", "Neither have I. Let's start them tomorrow."],
  ["You see the game last night?", "Got called out in the second half. Missed the whole thing.", "We lost anyway."],
  ["Quiet shift so far.", "Don't say it.", "Too late. I said it."],
  ["Remember that guy who reported his car stolen and it was in the next street?", "Every week. Same guy. Same street."],
  ["My feet are killing me.", "New boots?", "Old feet."],
  ["Dispatch keeps sending us to the same noise complaint.", "The drummer?", "The drummer. He drums louder when we leave."],
  ["Did you fill the car up?", "I thought you did.", "We're on fumes again, aren't we."],
  ["What's for lunch?", "The taco van by the park.", "We had that yesterday.", "And it was great yesterday."],
  ["The new recruit wrote a ticket for a parked bicycle.", "On what grounds?", "Parked too confidently."],
  ["You hear about the chase in Dogpatch?", "Heard. Three cars, one pickup and a dog that got loose."],
  ["My kid wants to be a cop when she grows up.", "Talk her out of it.", "She wants to be a cop on a horse. I can't compete."],
  ["How long till you retire?", "Six years, four months, eleven days.", "Not that you're counting."],
  ["The lieutenant wants more foot patrols.", "With these knees?", "He says it builds character."],
  ["Did that tourist ever find his wallet?", "In his other pocket.", "Of course it was."],
  ["Your radio's on the wrong channel.", "No wonder it's been so peaceful."],
  ["Same old faces on this corner.", "They wave at us now.", "That's either good or very bad."],
  ["I've stopped four cars today. All of them were lost.", "Did you help?", "I gave them better directions than the satnav."],
  ["Want to swap shifts on Saturday?", "What's on Saturday?", "My wife's sister's thing.", "Say no more. I'll take it."],
  ["The heli crew got a new pilot.", "Is he any good?", "Flew over the stadium during the anthem. So, no."],
  ["Paperwork's worse than the job.", "Paperwork is the job. The rest is driving around."],
  ["Did you catch the guy with the shopping trolley?", "He was doing thirty downhill. I wasn't going to stand in front of it."],
  ["You think the chief reads our reports?", "He reads the first line and the last line.", "Then I'll make the middle more interesting."],
  ["Look at that guy staring at us.", "Everyone stares at us. It's the hats."],
  ["Did you clean the back seat?", "Is it bad?", "Somebody was sick last night and the window was up."],
  ["They want us to smile more on patrol.", "I'm smiling.", "That's your squint.", "It's both."],
  ["Gang unit says Rust Crew's quiet this week.", "Quiet means planning something."],
  ["Remind me why we took this job.", "Pension and the free coffee at the bakery.", "Right. Worth it."],
  ["Lady on the corner called us about a suspicious man.", "Who was it?", "Her husband. Back early."],
  ["My partner at the academy is a captain now.", "Good for him.", "He used to cheat at the fitness test."],
  ["Got a call about a cat in a tree.", "That's the fire brigade.", "That's what I told them. They said the fire brigade told them it's us."],
  ["Is that a speeding car?", "Driving isn't our problem today.", "Yeah. Let it go."],
  ["Keep an eye on the bank. They had a scare last month.", "I always keep an eye on the bank. Best toilets in town."],
  ["You still doing night school?", "Criminology.", "You're a cop.", "So I want to know what I'm doing wrong."],
  ["Busker by the station has a new song.", "About us?", "About the weather. He's diplomatic."],
  ["The heater in this car only does hot or off.", "Off then.", "Then we freeze. Hot then. We melt."],
  ["You eating that donut?", "Not in public. People make jokes."],
  ["Second shooting report this week. Turned out to be fireworks.", "Lantern Row?", "Where else."],
  ["Who's on the desk tonight?", "Patel.", "Good. He actually answers the phone."],
  ["You want to drive?", "You always say that when it's raining.", "Because I hate driving when it's raining."],
  ["That's the third time that man has asked me where the pier is.", "Maybe he likes you.", "Maybe he's never going to the pier."],
  ["Training day tomorrow. Defensive driving.", "Again? I passed last year.", "You hit a cone. They remember the cone."],
]);

export const GANG: Exchange[] = [
  ...talk({ role: 'gang' }, { role: 'gang' }, [
    ["You see that patrol go round twice?", "They're bored. Let them look."],
    ["Who's got the corner tonight?", "Me and you, till the others turn up.", "They never turn up on time."],
    ["My mum asked what I do for work.", "And you told her what?", "Customer service.", "That's not even a lie."],
    ["Stop playing on your phone. Eyes on the street.", "I can see the street from my phone. Reflection."],
    ["New kid wants in.", "How old?", "Says nineteen. Looks twelve.", "Send him home to his mum."],
    ["Who keeps leaving cans on the wall?", "Don't look at me.", "It's always not you."],
    ["Shoes are new?", "Saved for three months.", "Keep them off the grass. They look too clean for round here."],
    ["You hear about the bank job?", "Wasn't us.", "I know it wasn't us. We'd have bragged."],
    ["Car's slowing down.", "Just someone looking for parking. Relax."],
    ["Did you eat?", "Chicken shop. Twice.", "Twice?", "Second one was a different chicken."],
    ["Hot today.", "Hot and slow. Nobody's out."],
    ["Boss wants us quiet this week.", "How come?", "Too many police around since that chase. Nobody wants the heat."],
    ["You still owe me for the phone.", "Next week.", "That's what you said last time.", "And next week is closer now."],
    ["Who's that guy hanging round the shop?", "Don't know him. Watch him."],
    ["You going to your cousin's wedding?", "In a suit? Round here?", "You'd look sharp, man."],
    ["Rain's coming.", "Then we stand under the awning like professionals."],
    ["I'm tired of this corner.", "Every corner's the same corner.", "Deep."],
    ["Police came through earlier asking questions.", "What did you tell them?", "That I'm a bird watcher."],
    ["Lend me five.", "Five for what?", "A sandwich.", "For you or for someone you owe?", "Sandwich. Swear."],
    ["You think we'll still be doing this in ten years?", "I'll be on a beach somewhere.", "You hate sand."],
    ["Someone keyed my car.", "Out here? Nobody's that stupid.", "Someone was that stupid."],
    ["Heard the boss bought a boat.", "Where's he going to sail it?", "Round in circles, probably. Showing off."],
  ]),
  ...talk({ role: 'gang', crew: 'rust' }, { role: 'gang', crew: 'rust' }, [
    ["Dogpatch is ours. The Yards are ours. Nobody forgets that.", "Nobody's forgotten. Calm down."],
    ["Verde boys were seen on the docks road.", "How many?", "Two in a car. Driving slow.", "Tell the others. Eyes open."],
    ["Smells like diesel all day out here.", "That's the smell of home, brother."],
    ["Container yard guard asked me for a light.", "You give him one?", "Good relations. Never know when you need a gate open."],
    ["The cranes were going all night.", "Means ships. Ships means business."],
    ["Rust Crew since I was fourteen.", "And look how far you've come. A different wall to lean on."],
    ["Who painted over our tag by the warehouse?", "The council.", "The council's getting brave."],
    ["Warehouse on the corner's got new locks.", "Somebody's learning."],
    ["Verde think they can sell on our side of the tracks.", "They can think it. They can't do it."],
    ["Dock workers are on strike again.", "Good. Quiet yard. Quiet nights."],
  ]),
  ...talk({ role: 'gang', crew: 'verde' }, { role: 'gang', crew: 'verde' }, [
    ["Mission Flats is quiet today.", "Quiet's good. Quiet means everybody knows."],
    ["Rust guys were sniffing round the laundromat.", "Then they'll leave smelling clean."],
    ["Abuela on the third floor brought us food again.", "She still thinks we're a football team."],
    ["Verde twenty four. Since day one.", "Since your day one. I was here before you."],
    ["Taco truck's back on the corner.", "Best news all week."],
    ["Someone's painting murals on our walls.", "Is it any good?", "It's a tiger. Leave the tiger."],
    ["Rust Crew don't come south of the avenue.", "They don't come south because they know better."],
    ["The kid on the bike's been asking questions.", "Whose kid?", "Nobody's. That's the problem."],
    ["My little brother wants to join.", "Tell him to stay in school.", "I did. He laughed at me."],
    ["Music from that window all day.", "Old Rafa. He's earned it."],
  ]),
];
