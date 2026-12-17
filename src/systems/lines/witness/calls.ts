/**
 * Witnesses on the phone with real detail (the car's kind, colour, plate and way; your clothes and
 * gun), police radio in a chase naming the car, and officers shouting specific commands.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const CALLS: Bank = {
  // (no car details: the caller saw a car but not what kind)
  witnessCall: [
    {
      lines: L(`
        Yes, a car. He's taken a car. I'm trying to see the plate.
        He was in a car and he drove off. Fast. Very fast.
        The car went that way. I'm pointing. You can't see me pointing.
        I didn't get the plate. I'm sorry. It all happened so fast.
        Hello, police? He's got a car now. He's driving.
        A car, a car. What kind? I don't know cars. A normal car.
      `),
    },
  ],

  witnessCallCar: [
    {
      tier: 'good',
      lines: L(`
        Police? Yes. A {colour} {car}. He just took it. He's heading {heading}.
        It's a {colour} {car}, plates start with {plate}. Heading {heading} on {street}.
        Hello? I want to report a car. A {car}. {colour}. He's driving like a maniac.
        No, a {car}. {car}. Like the word. {colour}. Going {heading}.
        I got part of the plate. {plate}. Yes, {plate}. A {colour} {car}.
        He's in a {colour} {car}. On {street}. No, I didn't see his face. I saw the car.
        It was a {car}. I know cars. Definitely a {car}. {colour}, a bit scratched.
        Yes, I'm watching it now. {colour} {car}. It just turned. Going {heading}.
        I'm on {street}. A man took a {colour} {car} from the kerb. He's gone {heading}.
        Plates? Uh. {plate}. That's all I got. Something after that. {colour} {car}.
        He's in the {car}! The {colour} one! Hurry, he's getting away!
        A {car}. Yes, like the moving company ones. No, {colour}. Heading {heading}.
        I'm reading it off now. {plate}. {colour} {car}. Please hurry.
        The car's a {colour} {car}. The man? Dark hair, I think. The car I'm sure about.
        I wrote it on my hand. {plate}. {colour} {car}. Going {heading}, fast.
        It's the {colour} {car} you'll want. I'd know it again. It's got a dent now.
        You're looking for a {car}. {colour}. Last seen {heading} on {street}.
        Can you hear me? The sirens are loud. {colour} {car}! {heading}!
      `),
    },
    {
      when: { job: ['mechanic', 'cabbie', 'courier'] },
      lines: L(`
        It's a {car}, older model, {colour}. Rear light's cracked. Heading {heading}.
        Definitely a {car}. You can tell by the noise. {colour}. Plate starts {plate}.
      `),
    },
  ],

  witnessCallDescribe: [
    {
      tier: 'good',
      lines: L(`
        He's wearing a {shirt}. Running {heading}. Please hurry.
        A man, about thirty, {shirt}. He's got a {weapon}. He's on {street}.
        You can't miss him. {shirt}. He went {heading}.
        He's armed. A {weapon}. Yes, I'm sure. I'm hiding now.
        {shirt}. Dark trousers. He's walking, not running. That's what's creepy.
        He's on {street}, heading {heading}. {shirt}. Please send someone.
        A {weapon}. He's carrying a {weapon} in the street like it's an umbrella.
        I'm whispering because he's close. {shirt}. Going {heading}.
        Yes, the {shirt}. The {shirt}! How many {shirt}s do you think there are?
        He's got a {weapon} and a {shirt}. That's all I saw. That's all I needed to see.
        Man in a {shirt}, on foot, {heading}. I'm on {street}. No, I'm not following him.
        He just went past my window. {shirt}. {weapon}. {heading}.
        Description? {shirt}. Average height. Very bad attitude.
        He's still on {street}. {shirt}. Hang on, he's looking this way.
        He's heading {heading} on foot. You've got to stop him before he gets to the crowds.
      `),
    },
    {
      lines: L(`
        A man. A man with a gun. Please, just come.
        I can't describe him, I'm shaking. Just a man. A normal-looking man.
        He's walking away now. Slowly. Like he's not even worried.
        I only saw him from behind. Dark hair, I think.
        He's still here! He's still on the street!
      `),
    },
  ],

  copStepOut: [
    {
      lines: L(`
        Step out of the vehicle! Now!
        Driver! Out of the car! Hands first!
        Engine off! Keys on the roof!
        Show me your hands through the window!
        Open the door from the outside! Slowly!
        Out of the car and on the ground!
        Do not reach for anything! Out!
        Driver, turn off the engine!
        Get out of the car! Do it now!
        Hands on the wheel! Both hands!
        Don't you even think about driving off!
        Step out and face away from me!
        You're boxed in! Step out!
        It's over! Out of the car!
        Window down! Hands outside the window!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        Step out of the {car}! Now!
        Driver of the {colour} {car}! Out! Hands where I can see them!
        Out of the {car}! Face down on the road!
        Turn the {car} off and step out slowly!
        You in the {car}! Hands out of the window!
        Get out of the {car}! You've got nowhere to go!
      `),
    },
  ],

  copDropWeapon: [
    {
      tier: 'good',
      lines: L(`
        Drop the {weapon}! Drop it now!
        Put the {weapon} on the ground! Slowly!
        Let go of the {weapon}! Let it go!
        {weapon} on the ground! Kick it away!
        Drop that {weapon} or I will shoot!
        Hands off the {weapon}! Hands where I can see them!
        Put the {weapon} down! Do it now!
        Lower the {weapon}! Lower it!
        Don't you raise that {weapon}! Down!
        Drop the {weapon} and step back!
        Lose the {weapon}! Now!
        I see the {weapon}! Drop it!
        Put that {weapon} down, it's over!
        On the ground, the {weapon}! Then you!
        Drop the {weapon}, last warning!
      `),
    },
  ],

  copRadioChase: [
    {
      tier: 'good',
      lines: L(`
        All units, suspect vehicle is a {colour} {car}, heading {heading}.
        Suspect in a {colour} {car}, partial plate {plate}. Heading {heading} on {street}.
        Dispatch, we're behind the {car}. {colour}. Speed is excessive.
        Be advised, the {colour} {car} is now heading {heading}. Units ahead, set up.
        Suspect vehicle {colour} {car}, plate {plate}, reported stolen. Approach with caution.
        He's turned onto {street}. Still in the {colour} {car}.
        Unit seven, we've lost visual on the {car}. Last seen heading {heading}.
        Air unit, can you see a {colour} {car}? Heading {heading}, {district}.
        Suspect is driving erratically. {colour} {car}. Mounting pavements.
        All units, {colour} {car}, partial {plate}, do not lose him.
        Copy, {colour} {car}, {heading}. Moving to intercept on {street}.
        That {car} is damaged, front end. He won't get far. Keep on him.
        Suspect is on foot? Negative, still in the {car}. {colour}. {heading}.
        Shots fired from a {colour} {car}. Repeat, shots fired.
        Dispatch, confirm vehicle. {car}, I say again, {car}. {colour}.
      `),
    },
    {
      lines: L(`
        All units, suspect is fleeing at high speed. Stay on him.
        Pursuit continuing, suspect ignoring all signals.
        He's running every light. Clear the junctions ahead.
        Suspect vehicle has damage to the front. Repeat, front end damage.
        Air unit's on him. Ground units hold back and box him in.
        All units, suspect is on foot. {shirt}. Last seen heading {heading}.
        Suspect described as male, {shirt}, armed with a {weapon}.
        Be advised, suspect wearing a {shirt}. He's in {district}.
        Suspect on foot on {street}, {shirt}. Units converge.
      `),
    },
  ],
};
