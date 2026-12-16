/** About the district they are in. */
import type { LineSet } from '../types';
import { S } from './util';

export const DISTRICT: LineSet[] = [
  S({ district: 'strip' }, `
    The Wharf's all tourists in the day and sea lions at night.
    Smells like sourdough and diesel down here. I love it.
    The pier lights come on at dusk. Best show in town, and it's free.
    The clubs on the waterfront don't get going till midnight. Then they don't stop till four.
    Every bar on this strip has a happy hour. None of them are happy and none of them last an hour.
    Chowder stands, neon signs and a queue for everything. That's the Wharf.
    The sea lions bark all night. You get used to it. Then you go somewhere quiet and can't sleep.
    Tourists buy a keyring, a hat and a fridge magnet, then wonder where their money went.
    The pier's older than anyone alive. Creaks like it too.
    Bouncers on this strip know every face. Behave once and they'll remember you forever.
    Fishing boats come in at dawn and the party boats go out at dusk. Same quay.
    I work the late shift at a club here. My ears ring until lunch the next day.
    The arcade by the pier has machines older than me. Still eats coins like a gull.
    Street performers on every corner. A juggler, a statue man, and a guy who just shouts.
    You can eat your way down the Wharf in an evening. Crab, fries, doughnuts, regret.
    Friday nights the whole strip is one long queue for a taxi.
    The fish market opens before the sun's up. Loudest room in the city at five in the morning.
    Gulls here will take the chips right out of your hand. Hold on tight.
    Neon on wet boards after the rain. Prettiest thing in the city, if you ask me.
    Every club has a velvet rope and a man with a clipboard who hates you.
    Bachelor parties come down here in matching shirts. We can hear them three bars away.
    Boats moored along the quay all night. People live on some of them. Nice life.
    There's a diner on the corner open all night. Three in the morning, best pancakes going.
    The pier at sunrise, after everyone's gone home. Bottles and gulls. Very peaceful.
    I've seen three proposals on that pier and one breakup. The breakup was louder.
    Pickpockets love the crowds down here. Keep your hand on your wallet.
    The cops park a car at the end of the strip on weekends. Mostly they watch the drunks.
    Music from five clubs at once. It turns into one big song nobody wrote.
    This used to be all fish and nets. Now it's all fish tacos and photos.
    The ferry horn goes at ten. That's when the night really starts down here.
    I had my first kiss on that pier. Also my first seasickness. Same night.
    People come to {district} for a good time and leave with a hangover and a sunburn.
  `),
  S({ district: 'downtown' }, `
    Downtown empties out at six like someone pulled a plug.
    Every tower here has a bank in the lobby and a bank on the roof.
    The Financial District never sleeps. It just pretends to work.
    Forty floors of glass and not one window that opens.
    Lunch hour, the pavements fill with lanyards and sandwiches. Then they all vanish.
    Every coffee shop here has a queue of people on the phone ordering for their whole team.
    The wind between the towers will steal your hat, your papers and your will to live.
    Security in every lobby. Badge, smile, badge, lift. All day long.
    You can see the whole bay from the top floors. Most people up there face their screens.
    The bank on the corner has a vault the size of a tennis court. Allegedly.
    Weekends down here are dead. Just pigeons and the odd lost tourist.
    City Hall's not far. Lots of suits going in, lots of angry people coming out.
    Every tower has CCTV pointing every which way. You can't scratch your nose unseen.
    The armoured vans come and go all day. Nobody even looks anymore.
    People down here walk fast and look at nobody. It's a skill.
    There's a little park between two towers with six benches. Fight for one at lunch.
    The sun only hits this street for about an hour a day. The towers eat the rest.
    I clean the offices at night. Empty desks for miles. It's like a ghost town with carpets.
    You hear about deals worth billions in the queue for a sandwich here.
    Food trucks line up at noon. The burrito one has a queue round the block.
    Every lift up there has a mirror. Everyone checks their teeth. Every single one.
    The towers hum at night. All the computers running. Like a beehive made of glass.
    It's the only part of the city where you see more ties than dogs.
    They knocked down a lovely old theatre for that tower. I still miss it.
    Police station's not far from here. You see the cars come and go all day.
    {district}. Glass, steel, money and very tired people.
    There's always a protest outside one of these banks. Always a different cause.
    The pavements are so clean here you'd think nobody lives here. Nobody does.
    Sirens echo off the towers so you can never tell where they're coming from.
    Bars here fill up at five sharp. Suits loosening ties and shouting about the markets.
    The pigeons here are fat on croissant crumbs.
  `),
  S({ district: 'heights' }, `
    Nob Heights. Pretty houses, brutal hills.
    These old painted houses are older than anyone's grandparents.
    Park your car with the wheels turned to the kerb up here, or it ends up in the bay.
    The cable car groans up the hill like it's carrying the whole city on its back.
    Best views in town from the top. You earn them by the third block.
    Everyone up here has a bay window and a cat sitting in it.
    The streets are so steep the pavements have steps in places.
    I walk up this hill every day and it never gets easier. My calves are made of rope.
    Bikes come down these hills like rockets. Watch the crossings.
    Old money up here. Quiet street, clipped hedges, nobody talks to the neighbours.
    The houses are painted every colour you can think of. Someone did one purple. It works.
    There's a little bakery at the top of the hill. Croissants that make the climb worth it.
    Skaters bomb these hills at night. Mad. Completely mad.
    Fog sits in the dips between the hills. Some mornings you walk through clouds on your way to work.
    The houses lean on each other like old friends. No gaps between them.
    It's quiet up here at night. You can hear the foghorns from the bay.
    I've seen cars roll away on these hills. Handbrakes, people. Handbrakes.
    Fire escapes on the backs of half these places. Lovely for a summer evening on the roof.
    The view at night with the city lit below. Worth the rent. Almost.
    Delivery riders hate this district. You can see it in their faces at the top.
    Old couples up here have lived in the same house fifty years. Watch them on their porches.
    Every second house has a plaque about who used to live there. Nobody I've heard of.
    Gardens up here are tiny but people treat them like palaces.
    Taxis charge extra for the hill. They won't admit it, but they do.
    You can hear the cable car bell from every street in {district}.
    The church on the hill has a bell that rings at six. Every evening. Like a clock.
    The parking is impossible. People park on the pavement on two wheels.
    Running up these hills is a free gym. Running down them is a free hospital trip.
    Wind comes up off the bay and whistles through the old window frames.
    The rich live at the top. The views are the same at the bottom. Just upside down.
    Snow's never once fallen here, but every house has a shovel. Just in case.
  `),
  S({ district: 'harbor' }, `
    Dogpatch used to be all cranes and grease. Now it's cranes and craft beer.
    Lots of things change hands at the docks after dark.
    Don't wander the yards at night unless you know people.
    The Rust Crew hold a few corners round here. Don't loiter on theirs.
    Containers stacked like building blocks. You could get lost in there. People do.
    The arena's here. Big game nights, the whole district shakes.
    Old warehouses turned into flats. Exposed brick and a view of a crane.
    The ships come in at all hours. Horns at three in the morning. You stop hearing them.
    There's a chop shop in every second garage, people say. I don't say it. People say it.
    Forklifts have right of way down here. Learn that quickly.
    Breweries in the old boiler sheds. You can smell the hops from the bus stop.
    The fish market at the Wharf gets half its catch from the boats down here.
    Pubs down here open at six in the morning for the night shift. Proper pubs.
    Rust and salt on everything. Paint lasts about a year.
    The docks are guarded but the fences have holes. Everybody knows it.
    Trucks, trucks, trucks. You can't cross the road for trucks.
    I like it down here. Nobody pretends. Everyone's covered in something.
    At night the floodlights on the cranes make it look like a stage set.
    Rats the size of cats. Cats the size of dogs. Dogs the size of me.
    The old shipyard's still there behind the fence. Big rusting hulls nobody wants.
    Street art on every warehouse wall. Some of it's brilliant. Some of it's just a name.
    They're always promising to clean up {district}. They always find something more important.
    You hear sirens down here more than you'd like. Then they stop and it's very quiet.
    The canal runs out into the harbour. Smell changes about halfway.
    Union hall's on the corner. More arguments in there than in the courts.
    Railway tracks across the road, rails half buried. Bikes beware.
    You want cheap rent and big rooms? Here. You want sleep? Not here.
    People look out for each other in the yards. Hard place, good people. Mostly.
    The car parks behind the warehouses are empty at night. Racers use them. Don't tell anyone.
    Gulls follow the fishing boats in like a cloud.
    You can buy anything at the docks if you ask the right person. I don't ask.
  `),
  S({ district: 'coral' }, `
    Mission Flats has the best murals and the best burritos. Fight me.
    Sun always comes out here first. Something about the hills.
    Every corner here's got a taqueria and an opinion.
    Every wall's painted. There's one of a giant heron that took two artists a whole summer.
    Verde 24 hold a few corners round here. People are friendly, but you don't hang about on theirs.
    The market on a Saturday is brilliant. Fruit, music, someone grilling corn.
    Kids play football in the street till the streetlights come on. Every evening.
    Grandmas on their front steps watch the whole street. Nothing gets past them.
    I walk down to the beach after work. Twenty minutes and you're on sand.
    Music out of every window. Three songs fighting at once on a hot day.
    The bakeries here open at five. The smell gets you out of bed.
    It's warmer here than downtown. Always a few degrees. Locals swear by it.
    Low houses, wide skies. You can actually see the sunset here.
    Every family on this street has lived here three generations. They know everything about everyone.
    The murals change. Someone paints over one, someone paints a better one. Like a conversation.
    Tacos at midnight from the truck on the corner. Best in the city. I'll argue it with anyone.
    Rent's going up. The new cafes charge more for toast than the old ones charge for lunch.
    Parades here are proper parades. Drums, dancers, the whole street out.
    The church bell, the ice cream van and the mariachi from the restaurant. That's {district}.
    There's a community garden on the corner where a car park used to be. Tomatoes everywhere now.
    You can buy a whole meal for the price of a coffee downtown.
    The local boxing gym's been there forty years. Same owner, same punch bags.
    Laundromat on the corner is the social club. Everybody's news goes round with the socks.
    Nobody here is in a hurry. Except the bus. The bus is always in a hurry.
    The hills behind catch the morning sun. Gold for an hour on every wall.
    Lowriders cruise on Sunday afternoons. Slow and shiny. Beautiful cars.
    The street's loud, but it's a good loud. Like a family dinner.
    Someone's always fixing a car on the pavement. Always.
    People sit out on the steps on warm nights. Neighbours bring chairs.
    The art school kids moved in and the murals got wilder.
    Best coffee's at the little place with no sign. Ask anyone. They'll point.
  `),
  S({ district: 'lantern' }, `
    Lantern Row is the oldest street in the city. The lanterns get lit every night.
    Best dumplings are in the alley with no sign.
    New Year here is fireworks for a week straight.
    The lanterns are lit by hand every evening. Same family's done it for three generations.
    The bakery on the corner does buns so soft you'll forget your own name.
    Herbal shop on the main street has a wall of tiny drawers. The owner knows every one.
    The tea house up the stairs has been there since before the war. Same chairs, I think.
    Lion dancers at New Year come right down the middle of the street. Drums you feel in your chest.
    Morning here starts early. Delivery vans, fresh greens, people sweeping the front steps.
    Old men play board games in the little square. Huge crowds watching. Very serious.
    The roast meat shop has ducks hanging in the window. Best smell on the street.
    The red and gold of the lanterns at night. Prettiest street in the city, easily.
    Family businesses all down this street. Grandparents on the till, kids doing homework behind the counter.
    The calligraphy shop sells brushes made by hand. The old man there writes your name for free.
    Noodles pulled by hand in the window of the place on the corner. People stand and watch.
    The gate at the end of the street is older than the bank towers. And better looking.
    Tourists love it here. Locals love it too, but they know where the good places are.
    You can get the best soup in the city for a few bucks if you know which door to open.
    The temple's quiet even when the street's packed. Step inside, the noise just stops.
    There's a festival nearly every month here. Moon cakes in autumn, lanterns everywhere.
    Restaurants here are open late. Night shift workers come for noodles at two in the morning.
    The fish shop has tanks of live crabs. Kids press their faces to the glass.
    Grocers pile fruit on the pavement in pyramids. I've never seen one fall.
    The community hall does dance classes for pensioners. Ballroom, tai chi, everything.
    Rent's gone up here too. Some of the old shops have had to close. Sad to see.
    The dumpling ladies at the market can fold one in two seconds. I've timed them.
    Firecrackers at weddings here. Red paper all over the street the next morning.
    The bookshop here sells newspapers in four languages. And the best calendars.
    {district} at dusk, when the lanterns come on one by one. You have to see it.
    You can smell ginger and spring onion from the bus stop.
    People here have known each other for decades. Walk down the street with a local, it takes an hour.
  `),
  S({ district: 'canals' }, `
    Mind the bikes on the bridges. They don't stop for anyone.
    Houseboat rents are almost as bad as the canal houses now.
    Every one of these houses leans a little. Nobody minds.
    The houses are so narrow the staircases are basically ladders.
    There's a hook at the top of every gable. That's how you get furniture in. Ropes and prayers.
    Canal boats go by under my window. People wave. I wave back. It's a whole thing.
    Every bridge has bikes chained to it. Some of those bikes have been there for years.
    Cobbles everywhere. Heels are a mistake. Bikes are a bumpy mistake.
    The canal freezes some winters. Not enough to skate. Enough to try.
    The brick here is all different shades. Every house built by a different family.
    Flower boxes on every windowsill. Someone's always watering something.
    A car on these streets is a punishment. Narrow lanes, one way, bikes everywhere.
    Moored boats along every stretch. Some are homes, some are hire boats, some are sinking slowly.
    Cafes with two tables outside, squeezed onto the pavement by the water. Lovely.
    At night the bridges light up and the reflections double everything.
    People fish off the quay walls here. Patient folk. Not sure they ever catch anything.
    Ducks, coots and one very angry swan. Stay away from the swan.
    Everyone in {district} has a bike, a plant and an opinion about the council.
    Canal Circle has an obelisk in the middle and a lot of very confused drivers.
    The old warehouses here are flats now. You can still see the hoist beams.
    Bells from the church tower every quarter hour. You stop hearing them after a month.
    The water's darker than it looks. Deeper too. Don't fall in.
    There's a brown cafe on every corner. Wood panels, old clocks, coffee and gossip.
    Tourists stop in the middle of the bike lane to take photos. Every bridge, every day.
    Houseboats have the best little gardens. Pots of herbs on the roof.
    The canal's got everything in it. Bikes, trolleys, a scooter. Once, a piano.
    Tulip Green is a lovely little park. In spring it's a carpet of colour.
    Narrow houses, tall windows, big curtains left open. Nosy people's paradise.
    The bridges are steep for bikes. Everyone stands on the pedals going up.
    I love it here in the rain. The canals look like they're painted in silver.
    Quiet streets at night. Just water lapping and somebody's bike bell far off.
  `),
  S({ district: 'westgate' }, `
    The clock tower is never wrong. People set their watches by it.
    Pubs on every corner and the river at the bottom of the hill.
    It's always about to rain in Westgate. Always.
    The River Wend's been running through here since before there was a city. Brown and steady.
    Proper terraced houses round here. Brick, chimney pots and a tiny front garden.
    Pub quiz on a Tuesday. Same teams for twenty years. Same arguments.
    The Law Courts are just down the road. Wigs and briefcases every weekday morning.
    Kingsmere Common's lovely on a Sunday. Dogs, kites and old blokes with flasks.
    Fish and chips on the riverbank. That's a proper evening, that is.
    The bus stops here have queues. People actually queue. In a line. It's lovely.
    Westgate Circus has a statue in the middle that the pigeons have claimed.
    The clock tower chimes the quarters. You learn to tell the time without looking up.
    Everyone here says sorry. Even when you walk into them.
    Rowing boats on the Wend in summer. Rowing crews at six in the morning all year round.
    The corner shop owner knows everybody's order. Milk, paper, a bit of gossip.
    The pub by the bridge has a fire going nine months of the year. Best seat in the city.
    The Wend floods every few years. Old timers have flood marks on their door frames.
    Market on the high street on Saturdays. Veg, cheese, and a man selling old records.
    Red brick, grey sky, green park. That's {district} in three colours.
    Cup of tea solves everything round here. Burst pipe? Tea. Bad news? Tea.
    The terraces all look the same. You know your house by the colour of the door.
    Quiet, decent sort of place. Curtains twitch if you park badly.
    Pigeons, puddles and a pub. You won't go thirsty or dry.
    The church here has bells that ring for weddings on a Saturday. Lovely sound.
    The river path is lovely in the morning. Swans, joggers, a man walking a cat.
    Lads from the pub sing on the way home on a Friday. Badly. Every week.
    Proper bakery on the corner. Sausage rolls still warm at eight in the morning.
    The bridges over the Wend are old stone. Lean on the wall and watch the boats.
    Mind the potholes on the side streets. Some of them have their own postcodes.
    I've lived here thirty years and still haven't been inside the clock tower.
    Rain's just the weather here. You'd worry if it stopped.
  `),
  S({ district: 'palmcrest' }, `
    Can't park on the street up here. They'll tow you before the engine cools.
    Every hedge in Palm Crest has a security camera in it.
    My neighbour has a car for every day of the week. Literally.
    Pools in every back garden. Half of them never get used. Just to look at.
    The hedges are cut to the centimetre. Someone comes round with a ruler.
    Gardeners, pool cleaners and dog walkers. That's who you see on the street here. Never the owners.
    Big gates, long drives, and a buzzer that answers in a robot voice.
    Palm trees along every road. They planted them all at once. Not one's out of line.
    Crest Reservoir's lovely for a walk. You'll be the only one walking. Everyone else jogs.
    The Galleria's just down the hill. Designer shops and a car park full of very clean cars.
    There's a villa on the hill with eleven bathrooms. Eleven. For two people.
    Lawns so green they look painted. Some of them might be.
    Quiet up here. Really quiet. Just sprinklers and the odd leaf blower.
    Private security cars drive round slowly at night. They wave at the right people.
    Every second car is a sports car. The other half are big shiny off-roaders that never leave the tarmac.
    People here walk their dogs in jackets. The dogs, I mean. Little jackets.
    Hills and lakes and money. That's {district}.
    The views from the top are something. You can see the whole bay and half the city.
    I deliver here. The houses are so far apart, my legs are dead by the third.
    You can hear a car alarm up here from a mile away. Nothing else makes a sound.
    Sunset over the lake from one of these terraces. Must be nice. I'll never know.
    Every house has a name, not a number. Like they're boats.
    The neighbourhood watch here is more organised than the police.
    Tennis courts in the gardens. Nobody's ever playing.
    There's a hedge maze in one garden. Someone got lost in it at a party. Took an hour.
    The delivery vans come and go all day. Everyone up here buys everything.
    Big parties at the weekends. Valets parking cars on the lawns.
    They complain about the noise from the city. The city's a mile away.
    Pool parties in summer. You hear the music echo off the hills.
    The bus barely comes up here. Who'd take the bus? Exactly.
    Mansions with walls, walls with cameras, cameras with lights. Like little castles.
  `),
];
