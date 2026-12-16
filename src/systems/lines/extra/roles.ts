/**
 * Extra lines for people with a job: police radio and chat, clerks welcoming you and chatting by shop.
 * Radio by how wanted you are: routine calls at 0 stars, a search or chase at 1-2, a big hunt at 3-4,
 * the whole city at 5-6.
 */
import type { Bank } from '../types';
import { L } from './util';

export const ROLES: Bank = {
  copRadio: [
    {
      when: { maxStars: 0 },
      lines: L(`
        Dispatch, Unit 12. Back in service.
        Unit 8, can you take a noise complaint in {district}?
        Unit 8 copies. On my way.
        Dispatch to any unit, a shoplifter detained at the corner store in {district}.
        Unit 15, I'll take that one.
        Unit 4, show me on a meal break.
        Dispatch copies, Unit 4. Enjoy.
        Any unit near {district}, a car parked across a driveway.
        Unit 20, that's me. Two minutes.
        Dispatch, Unit 2. Running a plate. Hotel, Delta, nine, one, five.
        Unit 2, plate comes back clear. Registered owner, no warrants.
        Copy, clear. Just a warning then.
        Unit 17, welfare check on an elderly resident in {district}. Daughter can't get through.
        Unit 17 copies. Heading there now.
        Dispatch, Unit 17. Resident is fine. Phone was unplugged.
        Any unit, a lost child at the bus stop in {district}.
        Unit 9 en route. Is the parent on the line?
        Parent is on the line, Unit 9. She's two streets away.
        Unit 13, traffic lights out at the junction in {district}.
        Unit 13 copies. I'll direct traffic till they're fixed.
        Dispatch, Unit 6. Minor collision, no injuries. Exchanging details.
        Unit 6, do you need a tow?
        Negative, Dispatch. Both cars are driveable.
        Dispatch to Unit 10, report of a dog loose on the avenue.
        Unit 10 copies. I've got a lead in the boot somewhere.
        Unit 10, dog's back with the owner. Cancel that.
        Any unit, alarm activation at a shop in {district}. Likely false.
        Unit 3, I'll swing by.
        Unit 3, all secure. Alarm fault. Keyholder's coming.
        Dispatch, Unit 21. Show me doing a foot patrol in {district}.
        Unit 14, can you meet a caller about a stolen bike?
        Unit 14 copies. Do we have a description of the bike?
        Blue, ten speed, a basket on the front.
        Dispatch, Unit 19. I'm at the hospital with a prisoner. Be a while.
        Copy, Unit 19.
        Any unit, a man asleep on a bench in {district}. Caller's worried.
        Unit 7, I know him. I'll check he's alright.
        Dispatch, Unit 11. Shift change in ten.
        Unit 5, a report of kids throwing stones at the trains.
        Unit 5 copies. Heading to the line now.
        Dispatch to all units, quiet so far. Keep it that way.
        Unit 16, request a callback from the custody desk.
        Dispatch, Unit 16. Paperwork's done. Back out.
        Unit 22, can you cover the school crossing? Officer's off sick.
        Unit 22 copies. Got my hat.
        Any unit, a car alarm going off for an hour in {district}. Neighbours are fed up.
        Unit 1, I'll take it.
        Dispatch, Unit 1. Owner located. Alarm off.
        All units, the market is on in {district}. Expect traffic.
        Dispatch, Unit 9. Show me clear. Nothing found.
      `),
    },
    {
      when: { minStars: 1, maxStars: 2 },
      lines: L(`
        Dispatch to units in {district}, we've had a call. Male, around thirty.
        Unit 12, I'm close. Starting a search of the area.
        Unit 8, I've got eyes on someone matching. Hold on.
        Negative, Dispatch. Not our man.
        All units, a witness says he went that way. Check the side streets.
        Unit 15, nothing on the main road. Checking behind the shops.
        Dispatch, the caller's description is a bit vague. Dark top, that's it.
        Unit 4, I'm in the area. I'll take the north end.
        Unit 20, take the south end. We'll meet in the middle.
        Any unit, check the bus stops. He might try to get on a bus.
        Dispatch, Unit 2. Spoke to the shopkeeper. He's shaken but fine.
        Copy. Ambulance not required.
        Unit 17, a second caller. Same man, a block east.
        All units, he's on foot. Keep your eyes open.
        Unit 9, he's not on the main road. I've done it twice.
        Dispatch, I've got a car going too fast near {district}. Might be him.
        Unit 13, give me the plate if you can get it.
        Unit 13, didn't get it. Car's gone round the corner.
        Units, don't lose him. Second car is on the way.
        Unit 6, I'll come in from the other side.
        Dispatch, he might have gone into a shop. Checking.
        Unit 10, nothing here. The staff haven't seen him.
        All units, give it a few more minutes, then resume patrol.
        Dispatch, Unit 3. Lights on, following. He's not pulling over.
        Unit 3, keep a safe distance. Don't push it.
        Dispatch copies. Back-up is ninety seconds out.
        Unit 21, I'm at the junction. I'll pick him up if he comes past.
        Unit 14, the area's busy. Lot of people on foot.
        All units, he's probably not armed. Use your judgement.
        Unit 7, I think we lost him. Widening the search.
      `),
    },
    {
      when: { minStars: 3, maxStars: 4 },
      lines: L(`
        All units, this is a priority. Suspect is considered dangerous.
        Air 1 is up. Give me a direction.
        Air 1, last sighting was heading toward {district}.
        Dispatch, Interceptor 2 is joining. Where do you want me?
        Interceptor 2, take the parallel street. Cut him off.
        Unit 12, roadblock is set. Two cars across the road.
        Unit 8, he's coming your way. Get ready.
        Dispatch, he went straight past the block. Through the pavement.
        All units, he's still moving. Do not lose him.
        Air 1, I've got him. Light on him now.
        Air 1, lost him under the trees. Searching.
        Dispatch, raid team to the building he went into.
        Unit 15, back door's covered. Going in the front.
        Unit 15, ground floor clear. Moving up.
        Dispatch, the tactical team is rolling. Five minutes out.
        All units, he's armed. Repeat, he's armed.
        Unit 4, I'm taking fire. I'm pulling back.
        Dispatch copies. Units, keep your distance and wait for back-up.
        Interceptor 6, I'm on his tail. He's driving like a madman.
        Interceptor 6, civilians on the pavement. Easing off.
        Dispatch to all units, roads around {district} are closed.
        Unit 20, setting up a perimeter. Nobody in or out.
        Air 1, fuel's fine. We'll stay up as long as it takes.
        Dispatch, we need more cars. This guy won't stop.
        All units, check every car leaving the area.
        Unit 2, there's a car on fire on the avenue. Might be his.
        Dispatch, it's not his. He swapped cars.
        Units, new vehicle. We don't have the colour yet.
        Unit 17, I'm behind a car that might be him. Running the plate now.
        Dispatch, the plate's on the list. That's him.
        Air 1, he's on the water. Get the boat out.
        Dispatch, he's heading for the bridge. Block it.
        All units, the chief is on the radio. Keep it tidy.
        Unit 9, I'm in the alley behind the shops. Nothing yet.
        Dispatch, a caller saw him climbing a fire escape.
        Unit 13, we'll cover the ladders. He has to come down.
        Interceptor 3, I've got eyes. He's going west. Fast.
        Dispatch, he's getting away. Where's that roadblock?
        Unit 6, block's in place two junctions ahead.
        All units, nobody fires unless you have a clear shot.
      `),
    },
    {
      when: { minStars: 5 },
      lines: L(`
        All units, all stations. This is everything we've got.
        Dispatch, the Guard is in the city. Coordinate through command.
        Command to all units, the suspect is to be stopped. Whatever it takes.
        Air 1, the army helicopter's taking over. We're heading back.
        Dispatch, I've got soldiers on my corner asking for directions.
        All units, citywide lockdown in effect.
        Unit 12, the tank is on the move. Keep clear of it.
        Command, we've lost three cars in the last ten minutes.
        All units, he has killed officers. No risks. No heroes.
        Dispatch, every road out of {district} is blocked.
        Tactical 2, in position. Waiting for a sighting.
        Command, the hospitals are on alert.
        All units, check in. I want to know who's still standing.
        Unit 8, still here. Barely.
        Dispatch, he's been spotted. Everybody move.
        Guard 1, rolling. Two trucks behind me.
        Command, I've never seen anything like this.
        All units, keep the channel clear for command.
        Unit 20, civilians are panicking. We need people on the streets.
        Dispatch, he's in {district}. I'm sure of it.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Unit 11, a bar fight in {district}. Two men outside.
        Unit 11 copies. Here we go.
        Dispatch, Unit 4. Loud party. Turned the music down. For now.
        Any unit, a drunk driver reported on the avenue.
        Night units, there's coffee at the station if anyone needs it.
        Dispatch, Unit 19. Quiet out here. Nothing moving.
        Unit 3, I'm checking the shop doors on the high street.
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        Morning, all units. Rush hour's starting.
        Unit 7, traffic's backed up on the bridge. A breakdown.
        Dispatch, Unit 1. School run traffic is chaos.
        Any unit, a delivery van is blocking the road in {district}.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        All units, flooding reported on the low road. Avoid it.
        Unit 13, a car's slid into a wall. Driver's fine.
        Dispatch, visibility's poor. Keep your speed down.
        Unit 9, the drain's overflowing in {district}. Call the council.
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        All units, fog warning. Drive carefully.
        Air 1, can't fly in this. We're staying on the ground.
        Dispatch, I can barely see the car in front.
      `),
    },
  ],

  copChat: [
    {
      lines: L(`
        Everything okay?
        Just keeping an eye on things.
        Quiet today.
        Keep safe.
        Nothing to see here.
        Off you go, then.
        Busy day?
        All good here.
        Don't hang about too long.
        Stay out of trouble.
        Any problems round here?
        Everything alright with you?
        Just doing the rounds.
        Need directions?
        You live round here?
        Seen anything odd today?
        Be careful crossing here.
        Not much happening.
        Watch your bag in the crowds.
        Long shift today.
        Same as always.
        Nice day for a walk.
        Station's that way if you need us.
        I'm just on patrol.
        Got somewhere to be?
        Let us know if you see anything.
        Just checking in.
        Take care.
        Okay. Carry on.
        Nothing to worry about.
        Good to see people out.
      `),
    },
    {
      when: { sex: 'f' },
      lines: L(`
        Hi. Can I help you with anything?
        Afternoon. Mind your pockets round here.
        Hi there. Just passing through?
        Hello. All good today?
        Hi. Shout if you need anything.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Not long till I retire. Counting the days.
        This street was all shops when I started.
        My knees don't like the night shift anymore.
        Been doing this since before you were born, probably.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Hi. First month on this beat.
        Still learning the streets round here.
        My sergeant says I talk too much. Anyway, hi.
        It's not like on the telly, this job.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Late one. Heading home?
        Quiet out. Let's keep it that way.
        Get yourself home, eh.
        Not a good street this late.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Wet one. Stay dry.
        Rain keeps the trouble indoors at least.
        This hat's useless in the rain.
      `),
    },
  ],

  clerkWelcome: [
    { when: { shop: 'store' }, lines: L(`
      Hiya. Just shout if you need me.
      Hello. Baskets by the door.
      Hi. We've got a deal on bread today.
      Afternoon. Milk's at the back.
      Hey. Everything's where it was last time.
      Hello. Card machine's working today.
      Hi. Don't mind the boxes, deliveries came in.
      Morning. Papers are on the rack.
      Hey there. Two for one on the crisps.
    `) },
    { when: { shop: 'bank' }, lines: L(`
      Good afternoon. Next window, please.
      Hello. Have you got a ticket?
      Hi. How can I help today?
      Welcome. Please wait behind the line.
      Good morning. Paying in or taking out?
      Hello. Bear with me, the system's slow.
      Hi there. Have you got your card with you?
      Afternoon. Someone will be with you in a moment.
      Hello. Take a seat if you like.
      Hi. The machine outside is out of order, sorry.
    `) },
    { when: { shop: 'gunstore' }, lines: L(`
      Hello. Have a look round.
      Hi. Anything in particular?
      Welcome. Ask if you want to see anything.
      Hey. Range is closed today, shop's open.
      Morning. Just put the coffee on.
      Hello. Keep your hands off the glass, if you don't mind.
      Hi. New stock on the back wall.
      Afternoon. You been in before?
      Hey there. Take your time.
    `) },
    { when: { shop: 'dealership' }, lines: L(`
      Hi there! Looking for anything in particular?
      Hello! Have a wander, no pressure.
      Welcome in. Coffee's free.
      Afternoon. Any car catch your eye?
      Hi! Got some great deals this week.
      Hello. Just browsing? That's fine.
      Hi there. Keys are at the desk if you want a closer look.
      Welcome! First car or upgrading?
      Morning! Fresh arrivals out the front.
      Hello. Let me know when you're ready to talk numbers.
    `) },
    { when: { shop: 'hospital' }, lines: L(`
      Hello. Take a ticket, please.
      Hi. What brings you in?
      Afternoon. Is it an emergency?
      Hello. Have you been here before?
      Hi there. Have a seat, we'll call you.
      Hello. Can you tell me your name?
      Hi. Fill in this form, please.
      Hello. Is anyone with you today?
      Hi. Waiting time's about an hour, sorry.
      Hello. How can we help?
    `) },
    { when: { shop: 'police' }, lines: L(`
      Front counter. What can I do for you?
      Hello. Reporting something?
      Afternoon. Take a number.
      Hi. Is it urgent?
      Hello. Have you got an appointment?
      Morning. What's happened?
      Hi there. Lost something?
      Hello. Bear with me, phone's ringing.
      Afternoon. Sign in at the book, please.
      Yes? How can I help?
    `) },
    { when: { shop: 'tackle' }, lines: L(`
      Hello. Going fishing?
      Hi there. Anything biting out there?
      Morning. Fresh worms in today.
      Afternoon. Need a hand finding anything?
      Hey. Rods are on the left.
      Hello. Been out yet today?
      Hi. Tide's good later.
      Welcome. Mind the bait fridge, it drips.
      Hey there. What are you after?
      Morning. Weather's not bad for it.
    `) },
    { when: { shop: 'pawn' }, lines: L(`
      Hello. What have you got?
      Hi. Looking or selling?
      Afternoon. Have a look round.
      Hey. Got anything for me?
      Hello. New stuff in the case.
      Hi there. Everything's priced, no haggling. Mostly.
      Hello. Don't touch the guitars, please.
      Hey. Back again?
      Afternoon. Take your time.
    `) },
    { when: { shop: 'fishmarket' }, lines: L(`
      Morning! What can I get you?
      Hello. Fresh in today.
      Hi. Selling or buying?
      Afternoon. Smell that? That's fresh, that is.
      Hey there. Bring it to the scales.
      Hello. Got a catch for me?
      Morning. Boats came in early.
      Hi. Mind the floor, it's wet.
      Hello, mate. What have you landed?
      Afternoon. Still a bit left on the ice.
    `) },
    { when: { shop: 'boutique' }, lines: L(`
      Hello. Let me know if you want to try anything.
      Hi. New range just in.
      Afternoon. Have a browse.
      Hello. Changing rooms are free.
      Hi. Anything I can help with?
      Welcome. Sizes are on the rails.
      Hello. Are you looking for anything special?
      Hi there. Just shout if you need another size.
      Morning. Take your time.
    `) },
    { when: { shop: 'diner' }, lines: L(`
      Hi. Table for one?
      Hello. Sit wherever you like.
      Morning. Coffee?
      Hi there. Menus are on the table.
      Afternoon. Be with you in a sec.
      Hey. Counter or booth?
      Hello. Kitchen's still open.
      Hi. Specials are on the board.
      Evening. Just you?
      Hey, hon. What can I get you?
    `) },
    { when: { shop: 'club' }, lines: L(`
      Alright. In you go.
      Hey. Have a good night.
      Evening. Coats to the left.
      Hi. Bar's at the back.
      Alright, mate. Busy tonight.
      Hey. Music's good tonight.
      Evening. Keep it friendly.
      Hi. Toilets are downstairs.
      Hey. Enjoy yourself.
    `) },
    { when: { shop: 'bodyshop' }, lines: L(`
      Alright. What's the damage?
      Hi. Pull it round the back.
      Afternoon. Let's have a look at her.
      Hey. Bring it in.
      Hello. Dents or paint?
      Alright, mate. What happened to this one?
      Morning. We can fit you in now.
      Hey there. Bumper or the whole lot?
      Hi. Leave the keys in.
      Afternoon. Won't take long.
    `) },
  ],

  clerkTalk: [
    { when: { shop: 'store' }, lines: L(`
      We're out of eggs, sorry. Delivery's tomorrow.
      Had a lot of people in this morning.
      Night shift's worse. You get all sorts.
      The fridge has been making that noise all week.
      Anything else for you?
      I've been here since six.
      Kids keep nicking the chocolate bars.
      The boss is never in. I run the place, really.
    `) },
    { when: { shop: 'bank' }, lines: L(`
      The system's being slow today. Sorry.
      Is there anything else I can help with?
      We close at four on Fridays.
      You'll need ID for that, I'm afraid.
      I'll just check that for you.
      Bear with me a moment.
      It takes three working days, sorry.
      Mondays are always busy.
      Please sign here.
      Was there anything else?
    `) },
    { when: { shop: 'gunstore' }, lines: L(`
      Most people start with a pistol.
      We've got cleaning kits too, if you need one.
      Ammo's on the back shelf.
      I've had this shop twenty years.
      Store it safe at home. That's all I ask.
      Range is round the back, members only.
      That one kicks a bit. Just so you know.
      Quiet week. Usually is before the holidays.
      Holster's extra.
      Anything else you want to look at?
    `) },
    { when: { shop: 'dealership' }, lines: L(`
      That one's very popular this year.
      Good on fuel, that one.
      We can sort the paperwork today.
      It's been a slow month, so there's room to talk.
      Lovely colour, isn't it.
      Low miles on that one.
      I drive one myself. Can't fault it.
      They hold their value, these.
      Have a sit in it, go on.
      I'll be at my desk if you need me.
    `) },
    { when: { shop: 'hospital' }, lines: L(`
      Someone will call your name.
      Doctor's running a bit late today.
      It's been a busy night.
      Any allergies?
      Just take a seat for now.
      We're short staffed, sorry.
      Have you eaten today?
      Try to keep still.
      Water's by the door if you need it.
    `) },
    { when: { shop: 'police' }, lines: L(`
      Fill this in and someone will be in touch.
      It might take a few days, I'm afraid.
      We're very busy at the moment.
      Have you got a reference number?
      You'll need to speak to an officer.
      Take a seat, someone will see you.
      Lost property is mostly phones and umbrellas.
      Is anyone hurt?
      I'll pass that on.
    `) },
    { when: { shop: 'tackle' }, lines: L(`
      Mornings are best for the lake.
      Canals are slow this time of year.
      Had a man in yesterday with a huge carp.
      Worms are fresh. Wriggly ones.
      Mind the hooks on the counter.
      Rain brings them up, they say.
      Pier's good when the tide's coming in.
      I go out every Sunday. Catch nothing. Love it.
      Line's on the hooks behind me.
      Anything else you need?
    `) },
    { when: { shop: 'pawn' }, lines: L(`
      That came in last week.
      Watches go quickly.
      I don't ask where things come from. Within reason.
      It's in good nick, that one.
      Prices are fair. Fairer than most.
      I'll give you a receipt.
      People sell all sorts. I had a stuffed owl once.
      Guitars, I've got too many guitars.
      Anything catch your eye?
    `) },
    { when: { shop: 'fishmarket' }, lines: L(`
      Boats were out early this morning.
      Bit of a slow week for fish.
      Eels sell well round here.
      Keep it cold and I'll pay more.
      The gulls have been at the bins again.
      Prices are on the board.
      Got some lovely mackerel in.
      My dad ran this stall before me.
      Watch your step, it's slippery.
      Anything else?
    `) },
    { when: { shop: 'boutique' }, lines: L(`
      That would suit you.
      We've got that in other colours.
      Try the bigger size, they come up small.
      That's one of our best sellers.
      It looks great on.
      We get new stock every month.
      Do you want me to hold that for you?
      The mirror's just there.
      That's on sale this week.
      Anything else you want to try?
    `) },
    { when: { shop: 'diner' }, lines: L(`
      More coffee?
      Food'll be ten minutes.
      Everything okay with your food?
      Can I get you anything else?
      Kitchen's busy tonight.
      Pie's good today.
      Sauce is on the table.
      Want the bill?
      Been on since six. Long day.
      We do breakfast all day.
    `) },
    { when: { shop: 'club' }, lines: L(`
      What are you having?
      Busy tonight.
      DJ's on later.
      Card or cash?
      Same again?
      Don't leave your drink.
      Toilets are that way.
      Last orders at three.
      It gets packed after midnight.
      You alright for drinks?
    `) },
    { when: { shop: 'bodyshop' }, lines: L(`
      She's taken a knock, this one.
      I can have that done in no time.
      Paint will match. Near enough.
      What colour do you want?
      Tyres look worn too.
      We see a lot of these.
      Leave it with me.
      I'll knock the dents out first.
      Bumper's had it. I'll fit a new one.
      Anything else need doing?
    `) },
  ],
};
