/**
 * More callers, officers and police radio: the car (kind, colour, plate, the way it went, the street),
 * your look on foot, and the officers' orders. Callers sound like who they are (old, young, local).
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const MORE_CALLS: Bank = {
  witnessCallCar: [
    {
      lines: L(`
        Yes, a {colour} {car}. The plate started {plate}. He's gone {heading}.
        It's a {car}. {colour}. No, I didn't see the driver properly. Just the car.
        Hello? Police? There's a {colour} {car} driving like a lunatic on {street}.
        I've got a partial. {plate}. On a {colour} {car}. Is that enough?
        He's in a {car}. Yes, a {car}. Don't ask me the year. It's {colour}.
        A {colour} {car}, heading {heading}, really fast. Like, really fast.
        Plate {plate}. P for... no, wait. It's {plate}. On a {car}.
        I'm looking at it right now. {colour} {car}, outside the laundrette on {street}.
        It's the {car}! {colour}! It nearly hit my daughter!
        He took off {heading} in a {colour} {car}. I'm shaking. Sorry. I'm shaking.
        Can you hear the engine? That's him. {colour} {car}. Going {heading} on {street}.
        I'm a taxi driver, I know cars. It's a {car}. {colour}. Plate {plate}.
        He's parked up now. The {colour} {car}. Engine running. Outside the chemist on {street}.
        {colour} {car}. Plate {plate}. I'll spell it again: {plate}.
        A {car}, sort of {colour}. It's getting dark. It could be darker.
        I'd say forty, fifty miles an hour. In a {car}. On {street}. It's a thirty zone!
        The {colour} {car} just went through the lights at {street}. All red. He didn't care.
        Okay, it's turning. It's turning {heading}. Still the {colour} {car}. Plate {plate}.
        I've got it on my dashcam. {colour} {car}, {plate}, right through the junction.
        He stole it. The {colour} {car}. I watched him break the window.
        Yes, I'll hold. But he's getting away. The {car}. {heading}. Hello?
        There's a police car following him already. The {colour} {car}. I'm just confirming.
        It's a {colour} {car}. Like the ones in the adverts, but battered now.
        Number plate {plate}. Like a road sign, but a plate. Do you need anything else?
        The guy in the {colour} {car} hit three bins and a postbox on {street}.
        A {colour} {car} just tore past my window on {street}, going {heading}.
        I'm at the bus stop on {street}. He's in a {car}. {colour}. Going {heading}.
        The {car}? Yes. It's got a dent in the side. A big new dent.
        Should I follow him? No? Okay. He's in a {colour} {car}. Going {heading}.
        He's doing doughnuts in the {colour} {car} in the supermarket car park. Doughnuts!
        It's the {car} again. Same plate. {plate}. He came back round.
        {colour} {car}. Partial plate {plate}. Driver's male, I think. Going {heading}.
        I'd know that {car} anywhere. My brother-in-law has one. {colour}. Same as his.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Hello, is that the police? A {colour} {car}. I wrote the number on my hand. {plate}.
        I don't know cars, dear. It was {colour}. A {car}, my grandson says. Going {heading}.
        Speak up, I can't hear you over him. The {colour} {car}! On {street}!
        I've been watching from my window. {colour} {car}. Third time he's been round. Plate {plate}.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yeah, it's a {car}, {colour}, plate's {plate}. I've got a video. Do you want the video?
        Okay so like, a {colour} {car}? Going {heading}? Super fast? He nearly took out my scooter.
        Bro, it's a {car}. Like, a {colour} {car}. I'm sending you the clip. Wait. Can I send you the clip?
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Hello, yes. A {colour} {car}, going like the clappers down {street}. Plate {plate}.
        Absolutely tearing it up, he is. {colour} {car}. Headed {heading}. Shall I stay on the line?
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Yes, I'm calling from Palm Crest. A {colour} {car} just came through the gate. We don't have {car}s here.
        It's a {colour} {car}. Very loud. Going {heading}. I've also called my security company.
      `),
    },
    {
      when: { job: ['cabbie', 'courier', 'mechanic'] },
      lines: L(`
        {car}, {colour}, early model. Plate {plate}. Driving like he's late for his own funeral.
        I've got a {colour} {car} two cars ahead of me, {plate}, heading {heading} on {street}. I'm in the cab.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        It's dark, but it's a {car}. {colour}, I think, under the streetlight. Going {heading}.
      `),
    },
  ],

  witnessCallDescribe: [
    {
      lines: L(`
        He's in a {shirt}. Average height. Walking {heading}. Very calm.
        Yes, a {shirt}. I'd know it anywhere. He's on {street} now.
        Male. Thirties, maybe. {shirt}. He's got a {weapon}. He's not hiding it.
        I'm behind a car on {street}. He's in the {shirt}. Please hurry.
        He went {heading}. On foot. {shirt}. That's all I saw, I swear.
        He's got a {weapon} in his hand. Like, out. Just out. On {street}.
        He's running {heading}. {shirt}. I can't keep up. I'm not trying to keep up.
        Dark hair, I think. The {shirt}'s the thing. You can't miss the {shirt}.
        He just walked into the alley off {street}. {shirt}. Has a {weapon}.
        I'll stay on the line. He's looking around. {shirt}. Oh, he's looking at me.
        He's not wearing a mask. Nothing. Just the {shirt}. Bold as anything.
        He looks like a normal guy. Normal guy, {shirt}, and a {weapon}. That's not normal.
        He's heading {heading} past the bakery on {street}. {shirt}.
        Medium build. Moves fast. {shirt}. Like he's done this before.
        Ten seconds ago he was right outside my door. {shirt}. Gone {heading}.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        A {shirt}, dear. Ever so bright. You can't miss it. He's going {heading}.
        He went past my gate. {shirt}. Rude-looking. I mean, he had a gun.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        He's wearing a {shirt}. Kind of a vibe, honestly. Not the point. Going {heading}.
        Okay, {shirt}, walking {heading}, has a {weapon}. I'm like, really scared right now.
      `),
    },
  ],

  copStepOut: [
    {
      lines: L(`
        Driver! Out of the car! Now!
        Turn the engine off and step out slowly!
        Hands out the window! Both hands!
        Open the door from the outside! Do it slowly!
        You're boxed in! There's nowhere to go! Step out!
        Engine off and throw the keys out the window!
        I want to see your hands on the wheel! Then out!
        Out of the car and face the ground! Now!
        Don't even think about reversing! Out!
        It's over, pal! Out of the vehicle!
      `),
    },
    {
      lines: L(`
        Driver of the {colour} {car}! Step out with your hands up!
        Out of the {car}! Slowly! Show me your hands!
        Get out of the {car} and lie face down!
        You in the {car}! It's done! Step out!
        Engine off, out of the {car}! I won't ask again!
        Step away from the {colour} {car}! Hands where I can see them!
        Plate {plate}, you're done! Out of the {car}!
        The {car}'s not going anywhere! You're not going anywhere! Out!
      `),
    },
  ],

  copDropWeapon: [
    {
      lines: L(`
        Drop the {weapon} right now! Right now!
        Put the {weapon} down on the pavement! Slowly!
        Let go of the {weapon} or I will shoot!
        {weapon} on the floor! Kick it away!
        Drop that {weapon}! Hands where I can see them!
        You've got a {weapon} and I've got six of us! Drop it!
        Point that {weapon} at the ground! At the ground!
        I said drop the {weapon}! Last warning!
        Put down the {weapon} and get on your knees!
        Don't you raise that {weapon}! Put it down!
        Drop the {weapon} and take two steps back!
        Nobody needs to get hurt! Drop the {weapon}!
        That {weapon} goes on the ground right now!
        Easy with the {weapon}! Put it down nice and easy!
        Drop it! Drop the {weapon}! Do it!
        {weapon} down! Hands up! Now!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Armed police! Drop the {weapon}! Drop it!
        Put the {weapon} down, sunshine! Now!
      `),
    },
    {
      when: { sex: 'f' },
      lines: L(`
        Put the {weapon} down! I'm not asking you twice!
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        Hey. Look at me. Put the {weapon} down and we all go home.
        Nice and slow. The {weapon} on the ground. That's it.
      `),
    },
  ],

  copRadioChase: [
    {
      lines: L(`
        Suspect vehicle is a {colour} {car}, partial plate {plate}, heading {heading}.
        All units, {colour} {car} now on {street}, travelling {heading} at speed.
        Dispatch, I've got eyes on the {colour} {car}. He's heading {heading} on {street}.
        Be advised, the {car} has front-end damage. Plate {plate}. Still mobile.
        Unit four, cut him off at the next junction. Suspect's in a {colour} {car}.
        He's mounting the kerb on {street}. {colour} {car}. Pedestrians in the area.
        Control, suspect {car} just went through a red at {street}. Heading {heading}.
        {colour} {car}, plate {plate}. Repeat, plate {plate}. Do not lose this vehicle.
        Eyes on the {car}. He's turning {heading}. I'm three cars back.
        Suspect vehicle {colour} {car}, reckless driving, multiple collisions.
        Air support, can you confirm the {colour} {car}? {heading} on {street}.
        The {car} is coming to you on {street}. {colour}. Fast.
        Lost visual on the {car}. Last seen heading {heading}. Requesting air.
        Regained visual. {colour} {car}, heading {heading} on {street}. In pursuit.
        He's driving a {car}. A {car}. Copy that. Yes, a {car}.
        Be advised, {colour} {car} was reported stolen. Plate {plate}.
        I'm alongside the {car} now. Request permission to PIT.
        {car}'s through the market. Stalls everywhere. Hold back, hold back.
        Suspect's wrong side of the road on {street}. {colour} {car}.
        All units, {colour} {car}, plate {plate}. Use caution, driver may be armed.
        Unit twelve, block {street} at the next crossing. {colour} {car} inbound.
        The {car}'s losing a wheel trim. Easy to spot. {colour}. Heading {heading}.
        Copy, {colour} {car}. We'll take the main road down {street}. Units two and five, take the parallel.
        Suspect made a hard turn {heading}. Still in the {car}.
        The {colour} {car} just clipped a cab. Cab's fine. Still in pursuit.
        He's doing over a hundred in a {car}. I didn't know they could.
        {car} has gone {heading} onto {street}. I'm on him.
        Witnesses confirm, {colour} {car}, partial {plate}. Going {heading}.
        Dispatch, I need a plate check. {plate}. {colour} {car}.
        Roadblock is set at the junction. Suspect {car} is ninety seconds out, heading {heading}.
        Suspect has gone through the roadblock. Repeat, through it. {colour} {car}, {heading}.
        Got a visual on the {car} from the bridge. Turning {heading}.
        Ten-four. {colour} {car}. I'm taking point.
        All units, the {colour} {car} has entered {street}. Pedestrians present. Watch your speed.
        Lost him at the lights. {colour} {car}. Last direction {heading}.
        Air support has the {car}. {heading} on {street}. Units, follow the light.
        Suspect vehicle is the {colour} {car}. I say again, the {colour} {car}.
        He's lit up the {car}'s hazards. Don't know why. Still running. {heading}.
        Suspect {car} is smoking. He won't get far. {heading}.
        Unit seven, I'm behind the {car}. He's braking. He's braking hard. He's off again.
        Eyes on the {colour} {car}. Plate {plate}. He's slowing for the junction on {street}.
        That {car} handles better than mine. Somebody should look into that.
        Dispatch to all units. Stolen {colour} {car}, {plate}, last seen {heading}. Ninety in a forty.
        The {car} went under the overpass. Watch the exits. {heading} exit most likely.
        I'm boxed by traffic. {colour} {car} pulling away {heading}. Somebody pick him up.
        Units at the roundabout, the {car}'s coming round. Two laps. He's deciding.
        Confirm the plate. {plate}. {colour} {car}. That's our guy.
        Copy that, air one. The {colour} {car} is heading {heading} towards the water.
        Suspect vehicle has a passenger. Unconfirmed. {colour} {car}. Use caution.
        All units, suspect in the {colour} {car} is not stopping. Pursuit continues {heading}.
      `),
    },
    {
      lines: L(`
        Suspect vehicle heading {heading}, travelling at speed. Units close in.
        Ten-four, we have the suspect in sight. Continuing pursuit.
        Suspect has rammed a unit. Officer okay. Pursuit continuing.
        I've lost him. Last direction {heading}. Setting up a perimeter.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Control, the {colour} {car} is down {street}, by the river. Heading {heading}.
        Suspect {car} has gone round the clock tower. Twice. Heading {heading} now.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Suspect {car} is in the hills. Narrow lanes. {colour}. Heading {heading}. Slow it down.
      `),
    },
    {
      when: { district: 'harbor' },
      lines: L(`
        {colour} {car} is down by the containers. Watch the cranes. Heading {heading}.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Hard to see. {colour} {car}, no lights. I repeat, running without lights. Heading {heading}.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Roads are slick. {colour} {car} sliding all over. Units, watch your braking. Heading {heading}.
      `),
    },
  ],
};
