/**
 * Useful hints about the city. Every one is a real game rule (see CLAUDE.md); no key names.
 * When a rule changes, fix or drop its tip.
 */
import type { LineSet } from '../types';
import { S } from './util';

export const TIP: LineSet[] = [
  // ---- the police: how they find out ----
  S(undefined, `
    Police never just appear. They come out of the three stations and drive to wherever the trouble is.
    A body doesn't stay a secret. Someone walks past, phones it in, and the police comb the whole area.
    Cameras inside shops send footage to the police. Shoot the camera first, or so I hear.
    A shop camera takes a second or two to report anything. People say if it's gone, it saw nothing.
    Witnesses stare first, then run, then phone. It takes them a few seconds. Long enough to think about it.
    If people only heard the shots and didn't see a face, the police know something happened but not who.
    Gunshots carry a long way. Folk two streets over will hear and some of them will call it in.
    The police can only chase what they know. A witness gives them a place, not where you are now.
    If somebody describes you, the police remember that face for a few minutes after a chase ends.
    A disguise kit from any corner shop and the police lose your description. Witnesses get muddled too.
    New clothes from a boutique and you're a new person, as far as a description goes.
    Even waving a gun around gets reported. People see a pistol, they're on the phone.
    People who saw a car involved give the plate. Then every patrol's looking for that car.
    Take a police car and it's on the hot list straight away. Even the body shop won't touch it.
    The body shop will respray a car, I hear. New colour, nobody recognises the plate. Not police cars, though.
    A driver who's just got out and sees you take his car will ring it in. Watch who's standing about.
    Nobody's arrested for defending themselves. Hit back at someone swinging at you and it's fair. Chase them and it's not.
    Gunfire that isn't yours just scares people. They scatter, but nobody calls about you.
    Walking into someone's flat uninvited is trespass. Someone's sometimes home, too.
    Shooting out a parked car's windows counts as vandalism. Small stuff, but it's on your record.
    Gang members never call the police. About anything. Not even a body.
    The officers in a passing car see what's in front of them. Not what's behind a wall.
    It's darker after nine at night. People see less, police too. The lights come back about five.
    Fog and rain cut how far anyone can see. Witnesses, police, the lot.
    Smoke grenades block sight, I hear. Police can't see through a thick cloud. Someone right beside you still can.
    If you get seen leaving, the caller tells the police which way you went. They'll search that way.
    Police who see a body will canvass the area for a few minutes. Hanging around it with a gun out is asking for it.
    Kill someone in a quiet spot and the stars don't come straight away. They come when the body's found.
  `),
  // ---- the police: the chase and the search ----
  S(undefined, `
    The police search clock only runs while officers are actually in the area. Leave the area and it runs faster.
    Lost the police? Get out of the search area. They'll give up quicker once you're gone.
    At low stars, the police shadow your car instead of ramming it. They get rough from three stars.
    Below three stars, officers won't shoot an unarmed driver. They'll chase and cuff you instead.
    The more stars you have, the more cars they send. One at first, then another every few seconds.
    From three stars the helicopter comes out. It has to actually see you, though.
    The police helicopter can't see through roofs. Get indoors, under a bridge, or under thick trees.
    Fog and rain shorten the helicopter's sight. Good weather to have a bad day.
    The helicopter loses you if you weave between tall buildings. In the open, it's got you.
    From three stars they set up roadblocks on the streets ahead of you. Not where you are. Where you're going.
    Roadblocks are planned from what the police know, not where you really are. Change your route.
    At four stars they bring out the armoured trucks. The windows on those are near bulletproof.
    At five stars the army joins in. At six, they say, there's no losing them at all.
    From three stars, if they lose you on foot, they raid the buildings near where you were last seen.
    Hiding in a building isn't a safe wait when you're very wanted. They'll go door to door.
    Police crews only get out once your car's been stopped a couple of seconds. Then they run.
    If a patrol sees you climbing onto a roof, they'll wait at the bottom of the fire escape.
    Officers can't cuff a swimmer. They just stand at the quay and wait for you to get out.
    Under the city, on the metro, nobody can see you. The police know which entrance you went down, though.
    The police will send a car to the next metro station if they saw you go down. Think about which way you ride.
    The bus driver will stop for the police if they see you on board. And from three stars some won't let you on.
    Driving isn't a crime here. No speeding tickets, no red light stops. Running people over is, though.
    The police don't care about your driving, but clipping a police car is another matter.
    Ramming police cars piles on the charges. One a few seconds, but they add up.
    Kill a lot of officers and the stars go right to the top. The whole city comes for you then.
    A police car that crashes itself chasing you isn't your fault. They still blame you for the chase.
    A long chase builds heat on its own. Two stars after half a minute, more if it drags on.
    The police at five stars search the whole city. No area, no boundary, just everywhere.
    Patrols already on the street can join a chase from three stars. They don't all come from the stations.
    Siren on in a stolen police car and the police can hear it on the radio. Not clever if you're wanted.
    Police cars won't pull out of a station in front of you. They wait till you've gone past.
  `),
  // ---- arrests, death, money ----
  S(undefined, `
    Hands up and still, with no gun out, and nobody shoots. At one or two stars it's quick and the bail's half.
    Get arrested and they take every gun you're carrying. The stuff in your backpack and your stash stays yours.
    Die and they patch you up at the nearest hospital. You keep your things. Hot money's gone, though.
    Money in the bank is safe whatever happens. Arrest, hospital, whatever. Put it in at any ATM.
    There's an ATM in most corner shops and in the bank. Deposit before you do anything stupid.
    Money from a bank job isn't yours till the heat's off. Get caught first and it's gone.
    Store tills go straight in your pocket. It's the big scores that stay hot.
    Throwables get confiscated on arrest too. Grenades, bombs, the lot.
    The hospital's always open. Wend General's the big one, but there are others.
    Starving won't kill you here. You just can't run as fast. Eat something anyway.
    Too tired and you can't sprint at all. Sleep in a bed you own and you wake up healed.
    You can only sleep when the police aren't looking for you. Hard to rest with sirens out.
    No money for escaping the police. No money for stunts. Money comes from jobs and from taking it.
    A first aid kit only gets used if you're actually hurt. Same with food if you're not hungry.
  `),
  // ---- shops and services ----
  S(undefined, `
    There's a gun store within half a kilometre of pretty much anywhere on land.
    Corner shops are everywhere. You're never more than a few streets from one.
    Shops won't serve you while the police are looking for you. Closed to wanted customers, they say.
    You've got to talk to the clerk first before they'll sell you anything. Gun away, mind.
    Every shop, diner and gun store in the city is open all hours. Day and night.
    The locker at the gun store is the same locker in every gun store. Leave something in one, collect it at another.
    Buy a home and you get a stash and a bed. The stash is the same in every home you own.
    Bigger homes come with garage spaces. One to three of them, depending on the price.
    Park a car at your own garage space and it'll be waiting for you there next time.
    A car you bought goes to your garage if you've got space. Otherwise it waits at the dealer.
    Gun stores sell grenades, sticky bombs, firebombs, smoke, flashbangs and spike strips. One at a time.
    Spike strips burst any tyre that rolls over them. Your own too, if you reverse onto one.
    The repair kit fixes everything on a car. You have to be standing right next to it, though.
    The body shop fixes your car, tyres, glass, the lot. Costs a bit more than a kit.
    Armour soaks up bullets well. Falls and crashes, not at all.
    A backpack only holds so much. Heavy stuff goes to your locker if you can't carry it.
    The vending machines do snacks for a few bucks. The coffee machines too.
    The jukebox in a diner is a dollar for three minutes of music.
    The arcade cabinets are a dollar a go. Rail Dash, it's called. Very addictive.
    Dealerships are spread across the city. There's one within a long walk of anywhere.
    Pawn shops sell second-hand stuff that changes every day. Cheap guns, worn armour, that sort of thing.
    Pawn shops buy fish and odd finds. They pay less than the fish market for fish, mind.
    The fish market at the Wharf pays full price for fish. Only fish, though.
    Clothes shops will sell you a new look. New outfit, new description, as far as the police go.
    The Guide on your phone lists the nearest of everything. Shops, stops, the lot.
    Lottery scratchers are mostly dust and dreams. Mostly.
  `),
  // ---- getting around ----
  S(undefined, `
    Buses stop mid-block on the avenues. A small fare and you can ride anywhere they go.
    You can't get on a bus with a gun out. Well, you can, but then you're hijacking it.
    The cable car stops for anyone standing beside it. Just wait there.
    Every district has a metro station. Ride it from one to the next and nobody sees you go.
    Parked cars on the side streets don't have keys. Hot-wiring takes a few seconds, and some have alarms.
    About half the parked cars have alarms. Bump one and the whole street turns to look.
    Bikes and scooters hot-wire quicker than cars. No glass to break, either.
    Most parked cars are on the side streets. Avenues have a few, but only mid-block.
    Take a moored boat and someone might report it. Like any theft.
    Jet skis and speedboats are moored at the quays on the canals, the river and the lakes.
    Boats burn fuel. There are fuel docks at the marina and on the moored stretches.
    A boat with holes in it sinks. Nobody drowns, though. You just swim.
    You can swim anywhere there's water. Climb out at any quay or bank. Nobody drowns in this city.
    A car that goes into the water sinks. Get out and swim for it.
    The water police come out on the lakes and the bay at three stars. On the water you're on.
    Fire escapes go up the backs of the low buildings. The roofs are walkable once you're up.
    Fall off a roof and it hurts. A lot. Mind the edge.
    Hold a siren in a police car or an ambulance and traffic pulls over for you.
    You can push an empty car if you walk into it. Not too fast, and not a heavy one.
    Standing on a car roof while it drives is a good way to get thrown off.
    Get out of a moving car fast enough and you tumble. It hurts.
    Motorbikes have no protection. Above about twenty-five you get thrown off in a crash.
    Rain makes the roads slippery. Tyres lose grip, especially round corners.
    Sand and mud slow you right down. Some cars just bog down in them.
    A burst tyre pulls you to one side. Keep it straight and ease off.
    A burning car blows up a few seconds later. Get out and get clear.
    Crashes rarely blow a car up on the spot. It burns first. That's your cue to leave.
    Kerbs can burst a tyre at speed. Mind the corners.
    Hedges in Palm Crest can be driven through. Slows you down, though.
    Roundabouts are one way. Give way to whoever's already going round.
    Buses and lorries take wide turns. Don't sit on their inside.
  `),
  // ---- activities ----
  S(undefined, `
    Fishing's good from the quays, the pier, the lake shores and the bay. You'll need a rod and bait.
    The bait and tackle shops by the water sell rods, worms and lures.
    Eels come out at night. Catfish too. Fish by day and you get different things.
    You can catch junk fishing. Old boots, cans. Now and then something worth money.
    A big catch might be too heavy to carry. Then you have to let it go.
    Street races happen late. Ten at night till four in the morning, at the meets.
    You pay an entry to race. Winner takes the pot. Lose and the money's gone.
    If a patrol spots the race crowd, the race is off and the entry's lost. No stars, though.
    The chop shops are down by the harbour. They pay for cars, more for the one they've ordered.
    Chop shops won't deal with you while you're wanted. Lose the heat first.
    Hot plates get half price at the chop shop. Everyone knows a hot car.
    There's a fence called Silk who'll buy stolen goods. Pays better than the pawn shops.
    Pawn shops won't take stolen goods while they're still hot. Wait a while.
    Pickpocketing's done from behind, slow and quiet. If they look round, you're caught.
    Mugging someone means they run off and hide. Most of them phone the police too.
    The armoured vans do rounds now and then. Those guards are not paid enough to be heroes.
    Heist jobs go better if you case the place first. Hang about the door, gun away.
    Gigs on your phone pay honest money. Get any stars and the job's off.
    Rideshare passengers won't get on a bike or into a police car. Or anything on fire.
    Every home you own has a bed. Sleep and the clock runs on eight hours.
    Contract work comes from the dens. Bars, a laundromat, a pool hall. Ask around.
    Contract handlers only pay at their own den, and only when you're clean.
  `),
  // ---- danger and the city ----
  S(undefined, `
    The Rust Crew run a few corners in Dogpatch. Hang around there with a gun out and they'll come for you.
    Verde 24 have corners in Mission Flats. Keep moving and nobody bothers you.
    Hurt one gang member and the whole crew turns on you. They remember.
    The army fort's in the south-west corner. Climb the fence and you're looking at three stars at once.
    The fort's guarded by towers and patrols. They see less at night, except in the floodlights.
    Get into a tank at the fort and it's four stars straight away. They don't mess about.
    Fire engines and ambulances come quickly when nobody's wanted. A burning car gets hosed down.
    Burning cars hurt to stand next to. Keep a few metres away.
    A blast behind a wall does less damage. Get something solid between you and it.
    Police helicopters never shoot. They just watch. That's bad enough.
    Ear witnesses can't describe you. People who saw your face can.
    A hedge stops a bullet. A little bush won't.
    Street lamps on the side streets bend if you hit them fast. Big trees and signal poles don't.
    Some people fight back if you punch them. Not if you've got a gun out, though.
    Point a gun at someone close for a moment and they'll hand over their wallet. Then they'll run.
    Car alarms make people stop and look. That's how you get seen.
    Drivers get road rage if you sit in their way or honk too much. Some of them carry.
  `),
  // ---- tips from people who would know ----
  S({ job: ['lawyer', 'security', 'journalist'] }, `
    Professional advice: the police only know what someone tells them. Keep the witness list short.
    I've seen cases fall apart because nobody could describe the man. Faces are everything.
    The descriptions police keep go stale. A few minutes after a chase, they're just guessing.
  `),
  S({ job: ['fisher', 'sailor'] }, `
    Best fishing's from a quay at night if you want eels. Lake if you want catfish.
    The fish market at the Wharf pays fair. The pawn shop won't give you half.
    Fuel up your boat at the docks before you go out. A dry boat just drifts.
  `),
  S({ job: ['mechanic', 'cabbie'] }, `
    A respray at the body shop and the police stop looking for your plate. Just not on a police car.
    Got a car you like? Buy a home with a garage and keep it there.
    Keep a repair kit in your bag. Saves a trip to the shop when someone shoots your tyres.
  `),
  S({ job: ['nurse', 'doctor', 'paramedic_offduty'] }, `
    If you're hurt, a first aid kit from any shop will patch you up. Don't wait.
    Arm and leg wounds heal on their own after a while. Till then your aim shakes or you limp.
    Falls from a height hurt more than people think. Armour won't help with a fall.
  `),
];
