/** About the weather right now. */
import type { LineSet } from '../types';
import { S } from './util';

export const WEATHER: LineSet[] = [
  S({ weather: 'clear' }, `
    Gorgeous day. You can see all the way across the bay.
    Sun's out. The whole city's come outside to blink at it.
    Clear skies. Even the bus drivers are smiling.
    Proper blue up there today. Doesn't happen often enough.
    Lovely weather. Everyone's eating lunch on the steps of City Hall.
    I took my jacket off for the first time this month. Felt like a holiday.
    Not a cloud. I'm suspicious. This city always has a cloud somewhere.
    Hot one today. The pavements in Mission Flats are like frying pans.
    Good day for the lake. Every bench at Mirror Lake will be taken by now.
    Sunshine makes people drive like idiots. Windows down, music up, eyes off the road.
    You can see the hills behind Palm Crest today. Usually they're hiding in the haze.
    Perfect drying weather. My washing's been out since seven.
    The canal water looks almost blue today. Almost.
    Warm enough for an ice cream. Cold enough that I'll regret it.
    Days like this I could almost forgive the rent.
    The beach will be heaving. Towels end to end from the pier to the point.
    Everybody's got sunglasses on. Even the people indoors.
    Bright as anything. My eyes haven't adjusted since winter.
    The sun's out and so are the tourists. Every one of them.
    Clear day like this, the bay's like glass. Fishermen will be out in force.
    I forgot sun cream. By four I'll be the colour of a fire engine.
    Blue sky over the clock tower. You don't see that in Westgate much.
    Cafes have put their tables outside. Instant holiday.
    Beautiful. Shame I've got to spend it in an office.
    The gulls are lazy today. Too warm to bother screaming.
    The park's full of people pretending they're in the countryside.
    Lovely evening light on a clear day. Everything goes gold for a bit.
    No rain, no fog. Something's wrong. Enjoy it before it's fixed.
    Good weather for the boats. Every jet ski in the city's out on the water.
    Sunny day and the roads are dry. Everyone's driving like they're in a race.
    It's warm enough that the dogs are lying flat on the pavement.
    You'd think it was summer somewhere else. Not here, here it's just a lucky day.
    I can smell cut grass and sun cream. Best smell in the world.
    I've got the windows open at home for the first time in weeks.
    Days like this, I walk instead of taking the bus. Saves the fare and my sanity.
    The fountain at the circle's full of kids splashing about.
    Clear and sharp today. You can see every window in the towers downtown.
  `),
  S({ weather: 'clear', time: 'night' }, `
    Clear night. You can actually see a few stars over the bay.
    Crisp tonight. No clouds to keep the warmth in.
    Look at that moon over the water. Worth stopping for.
    Clear sky, cold air. Good night for a walk.
  `),
  S({ weather: 'clear', age: 'old' }, `
    Sun on my old bones. Best medicine there is.
    In my day we'd have gone to the beach on a day like this. Whole street would go.
  `),
  S({ weather: 'fog' }, `
    Fog's in. Can't see the end of my own arm.
    Pea soup out there. You'd lose a bus in this.
    The fog rolled in at four like clockwork. You can set your watch by it.
    I love the fog. Everything goes quiet. Like the city's holding its breath.
    The towers downtown just stop halfway up. Like someone rubbed them out.
    Drivers can't see a thing in this. Watch yourself crossing.
    My hair's gone flat. The fog does that. It's like walking through a cloud.
    You can hear the foghorns from the harbour. Low and sad. I like them.
    The streetlamps just glow in this. Little orange balls floating in the grey.
    Can't see the clock tower. Have to guess the time like it's the old days.
    The police helicopter won't see much in this. Neither will anyone else.
    Fog muffles everything. Cars, voices, footsteps. Bit eerie, honestly.
    I walked straight into a bin. Didn't see it coming. Bin wasn't hurt.
    The bay's completely gone. Just white, all the way out.
    Damp in your bones, this. Gets in your coat, your shoes, your mood.
    Boats stay in on days like this. Not worth the risk.
    You can't see three cars ahead on the avenues. Everyone's crawling.
    Proper fog. People turn into shapes and then into people right in front of you.
    I wear bright colours in the fog. Rather be seen than flattened.
    The fog hides everything. Good for some people, I suppose.
    Every sound echoes funny in this. Footsteps behind you that turn out to be in front.
    Fog's thick on the canals. The bridges just disappear into nothing.
    My glasses keep steaming up. I'm walking blind.
    I've lived here forty years and the fog still makes me feel like I'm in a dream.
    Driving in this is madness. Headlights just bounce back at you.
    Fog days are cosy days. Tea, blanket, window. That's the plan.
    The gulls go quiet in the fog. Even they can't see where they're going.
    Can't see the hills. Can't see the water. Could be anywhere.
    Everybody's a stranger in the fog. More than usual.
    It'll burn off by noon. It always says it will. It never does.
    You can feel it on your face, the fog. Like a wet ghost brushing past.
    Witnesses in this would struggle. You can barely see your own feet.
    The tops of the cranes at the docks just vanish. Like they go up forever.
    I took a wrong turn three times walking home. My own street.
    Fog in the morning, fog in the evening. Bit of grey in the middle.
    Cars appear out of nowhere in this. Silent, then right there.
    It makes the city smaller. You only see your own little bubble.
  `),
  S({ weather: 'fog', time: 'night' }, `
    Fog at night is a different animal. Streetlights look like ghosts.
    Creepy out tonight. Every shadow looks like someone standing there.
    You can hear people in this before you see them. Not sure I like it.
  `),
  S({ weather: 'fog', age: 'old' }, `
    Fog was worse when I was a boy. Proper yellow stuff. You'd taste it.
    The fog gets in my knees. They predict it better than the weather man.
  `),
  S({ weather: 'rain' }, `
    Raining again. Of course it is.
    Wet out. My socks gave up an hour ago.
    I've got an umbrella, but the wind's turned it inside out twice.
    The roads are like soap in this. Saw a car slide right through a junction.
    Rain on the canals. Every drop makes a little ring. It's almost pretty.
    Everybody's hiding under awnings. Whole street's crammed into doorways.
    The buses are packed in the rain. Wet coats and steamed-up windows.
    Puddles everywhere. Some of them are deeper than they look. Trust me.
    Rain makes everything shine at night. The neon looks twice as bright on wet streets.
    I came out without a coat. Rookie mistake. I've lived here eleven years.
    Cars drive through puddles on purpose. I've been soaked three times today.
    The cafes are full. Everyone's having a second coffee just to stay dry.
    Gutters are overflowing on every corner. Drains can't keep up.
    The fishermen love this. Say the fish bite better in the rain.
    Wet weather, short tempers. Watch the drivers today.
    The rain's coming in sideways off the bay. Umbrellas are useless.
    I like the sound of rain on a car roof. Not so much rain down my neck.
    Fewer people out in this. The streets feel almost empty.
    My shoes are squelching. Every step, a little squelch.
    Rain makes it hard to see out of a car window. Hard to see in, too.
    The parks are mud now. Dogs love it. Owners don't.
    The river's up. It's lapping right at the quay walls.
    You can smell the rain on hot pavement. Lovely, that smell.
    Rain stops play everywhere. Building sites, football, street markets.
    Everyone's driving slowly, finally. Took a downpour to calm them down.
    Brakes take longer in the wet. Leave a gap. Nobody leaves a gap.
    Taxis vanish the second it rains. Where do they all go?
    The gulls are huddled on the roofs. Even they've had enough.
    I could wring my coat out and fill a bath.
    Good day for staying indoors, if you've got an indoors.
    The rain's washing the streets clean. First time in weeks.
    Bit of rain never hurt anyone. That's what my mum said. She had an umbrella.
    The lake's got a mist on it in the rain. Like steam off a bath.
    Every bus stop shelter has six people in a space for two.
    Rain on a Sunday. Nothing to do but watch it.
    Splash. That's me, walking through every puddle I can't see.
    Wet streets mean the bikes come off. Saw a courier go down on the cobbles.
  `),
  S({ weather: 'rain', time: ['evening', 'night'] }, `
    Rainy night. The streetlights make long gold stripes on the road.
    Wet night out. The bars will be packed and steaming.
    Rain at night always feels like a film. A sad one.
  `),
  S({ weather: 'rain', age: 'old' }, `
    My joints told me this was coming. They're never wrong.
    I've got my rain hat, my rain coat and my rain face on.
  `),
  S({ weather: 'rain', age: 'young' }, `
    My phone got wet in my pocket. If it dies, I die.
    I don't own an umbrella. I just walk faster.
  `),
];
