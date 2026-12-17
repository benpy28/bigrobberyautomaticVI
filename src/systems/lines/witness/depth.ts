/**
 * Depth for the witness situations a player hears most (shouts in a chase, survivors, recognition,
 * callers, police radio), so a long session rarely repeats. Warmth and sex variants, the funny and the
 * deadpan next to the terrified.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const DEPTH: Bank = {
  survivorMany: [
    {
      when: { warmth: 'warm' },
      lines: L(`
        I tried to hold her hand. Someone should hold their hands. Can I go and hold their hands?
        They were nice people. All of them. We said good morning to each other. Every day.
        I'll tell their families they weren't alone. That's what I'll tell them.
        Whatever happened to you, it wasn't them. It wasn't them that did it to you.
      `),
    },
    {
      when: { warmth: 'cold' },
      lines: L(`
        Don't talk to me. You don't get to talk to me.
        I'm not going to cry in front of you. You don't get that.
        Finish your business and get out of my sight.
        I'm memorising you. That's all I'm doing. Memorising.
      `),
    },
    {
      when: { sex: 'f' },
      lines: L(`
        I'm someone's mother. I'm someone's daughter. Please remember that.
        My husband's waiting in the car park. He heard it. He must have heard it.
        I came in for one thing. One thing. I can't even remember what it was now.
      `),
    },
    {
      when: { sex: 'm' },
      lines: L(`
        I should've done something. I'm a big guy. I should've done something.
        I've never been so scared. I'm forty years old and I'm shaking like a kid.
        My brother's going to ask why I didn't stop you. What do I tell him?
      `),
    },
    {
      lines: L(`
        I can smell it. The smoke. The gun smoke. It's in my mouth.
        I heard you change the magazine. Click. I'll hear that click forever.
        You stepped over them. You just stepped over them like they were bags.
        Is this for money? Is there money in this? There's no money in here.
        I can't count. I tried to count them and I lost count. How do you lose count?
        Nobody even screamed at the end. It just went quiet.
        My phone keeps buzzing. It's my wife. I can't answer it. My hands won't.
        The radio's still on. Some song about summer. It's still playing.
        I need you to know I won't do anything. Not now, not ever.
        It's all on the floor. The shopping. The people. All on the floor.
        Every time you move I flinch. I can't help it. I'm sorry.
        Tell me what you want me to say and I'll say it.
      `),
    },
  ],

  survivorFew: [
    {
      when: { warmth: 'warm' },
      lines: L(`
        He was a good man. You should know that. He was a good man.
        I'm going to stay with him till they come. Somebody should.
        You don't have to be this. Whoever you are, you don't have to keep being this.
      `),
    },
    {
      when: { warmth: 'cold' },
      lines: L(`
        Don't speak to me. Just don't.
        I've nothing to say to you. Nothing.
        Move along. I'll talk to the police, not you.
      `),
    },
    {
      lines: L(`
        It's still echoing. In my head. Bang. Bang.
        I was holding the door for him. I was holding the door.
        He looked surprised. That's the worst bit. He just looked surprised.
        I thought it was a joke. A prank. Then he fell.
        Please, you've done it. It's done. You don't need me as well.
        Somebody's going to have to mop that up. Somebody's going to have to do that.
        I'm going to keep my eyes on the floor. Okay? On the floor.
        Can I at least close his eyes? Please. Let me close his eyes.
      `),
    },
  ],

  stuntWow: [
    {
      lines: L(`
        Did you see that?! He went right between them!
        Hey! Did anyone see that?! Anyone?
        Wait, rewind! Did that actually happen?
        Two wheels! He was on two wheels!
        Look at the skid marks! Look at them!
        That was mental! Proper mental!
        He just threaded a cop car and a bus! A bus!
        Oh my God, oh my God, did you see the jump?
        I'm shaking! I'm shaking and I wasn't even in it!
        Nobody's catching that! Nobody!
        He's a madman! An absolute madman!
        Did you see the sparks off the bottom of his car?
        He landed it! How did he land it?
        Wait till I tell everyone at work!
        The police nearly took each other out trying to follow that!
        Who drives like that? Who actually drives like that?
      `),
    },
    {
      when: { sex: 'f' },
      lines: L(`
        Did you see that? My heart's going a million miles an hour!
        Oh my word! Did you see him go sideways?
      `),
    },
  ],

  chaseNarrate: [
    {
      lines: L(`
        Here they come again! Round the block!
        That's the fourth time past! He's going in circles!
        Get the kids off the road! He's coming back!
        He's making a run for the bridge! They've blocked it!
        They're trying to box him in! He's not having it!
        He's through the junction! Red light and everything!
        There's a roadblock up there! He's going for it!
        He's jumped the kerb! He's going through the park!
        Look out, he's coming back this way!
        Police! He went down the side street!
        Ha, the police car just went the wrong way!
        Get your phone out! Get it out! Film it!
        The helicopter's over the roofs! Look up!
        Somebody tell them he doubled back!
        Mind yourself! They're coming through!
        I've never seen so many sirens!
      `),
    },
  ],

  shoutRecognise: [
    {
      lines: L(`
        Excuse me! Yes, you! I saw you earlier!
        Everybody, that's the man! Right there!
        I'm calling them. I'm calling them right now. It's him.
        Don't you look at me like you don't know me!
        It's the same guy! He's just walking around!
        Somebody stop him! He did it! He's the one!
        Police! Over here! It's the one you're after!
        Look at him, cool as you like! After what he did!
        You think we forget? We don't forget!
        Hey! Remember me? I remember you!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        I saw you at {place}! I'll tell everyone I saw you at {place}!
        You did {place}! Everyone, he did {place}!
        That {shirt}! I'd know that {shirt} on a dark night!
        Somebody get the police! The guy from {place} is right here!
      `),
    },
  ],

  shoutYouKilled: [
    {
      lines: L(`
        You've got some nerve, walking past here!
        Don't you dare come back here! Don't you dare!
        That's him! That's the one who shot them all!
        I saw you kill them! I saw your face!
        Killer! Everyone, he's a killer!
        Stay back! Somebody, he's back!
      `),
    },
  ],

  shoutKilled: [
    {
      lines: L(`
        No! Somebody help him! Please!
        He's been shot! He's been shot!
        Is he breathing? Oh God, is he breathing?
        Help! There's a man bleeding here!
        Somebody stop him! He's walking away!
        Did you see what he just did?!
        He just killed someone! Right in front of us!
        Call the police! Call them now!
      `),
    },
  ],

  shoutCarTheft: [
    {
      lines: L(`
        Hey, mister! That's not yours!
        Wait! That's not your car! Wait!
        I've got your face! I've got it on camera!
        Somebody call the owner! He's in the barber's!
        He's taking it! He's actually taking it!
        Hey! Car thief! Right here!
      `),
    },
  ],

  recogniseCar: [
    {
      lines: L(`
        That's the one off the news! The car! That's the car!
        Look! The car the police are after!
        That's the car they were talking about on the radio!
        Isn't that the stolen one? It is! It's the stolen one!
      `),
    },
  ],

  witnessCallCar: [
    {
      tier: 'good',
      lines: L(`
        Okay, so, it's a {colour} {car}. He's just gone past me. Going {heading}. Hurry.
        There's a man in a {colour} {car}. He's the one. The plate starts {plate}.
        I'm looking at it right now. {colour}. A {car}. Driving off {heading}.
        A {car}. A {colour} one. He nearly hit me with it. He's going {heading}.
        I'm reading the plate to you. {plate}. That's all I can see. It's a {colour} {car}.
        Get someone to {street}. There's a {colour} {car} and the man in it has a gun.
      `),
    },
  ],

  witnessCallDescribe: [
    {
      tier: 'good',
      lines: L(`
        I'm on {street}. Man in a {shirt}. He's going {heading}.
        He's in a {shirt}. He's got a {weapon} out. In broad daylight.
        Description? {shirt}. That's the main thing. Very {shirt}.
        He went {heading}, on foot. {shirt}. I'm not going after him.
        A {weapon}. And a {shirt}. I've never been so scared in my life.
      `),
    },
  ],

  copRadioChase: [
    {
      tier: 'good',
      lines: L(`
        Suspect vehicle is a {colour} {car}. Unit nine has visual.
        Units on {street}, a {colour} {car} is coming at you fast. Partial plate {plate}.
        Air unit reports the {car} has turned {heading}.
        Speeds in excess of a hundred. {colour} {car}. All units, be advised.
        We have a {colour} {car} driving on the pavement in {district}. Pedestrians at risk.
        Suspect has rammed a unit. {colour} {car}. Officer okay, vehicle disabled.
        That {car} is running out of road. Keep the pressure on.
        Units ahead, spike strip at the next junction. Target {colour} {car}.
      `),
    },
  ],

  talkSawCarTheft: [
    {
      lines: L(`
        You think nobody notices? This whole street notices.
        Everyone saw. Even the cat saw.
        I'm not going to say anything. I'm going to think it very loudly.
        That was quick. Too quick. You've done that before.
      `),
    },
  ],

  talkSawChase: [
    {
      lines: L(`
        That was you, wasn't it? The one they were chasing?
        You've got the look of someone who's just been in a car chase.
        I nearly got run over by a police car. Because of you.
        All that noise. My baby just got to sleep.
        You must have used half a tank of petrol in five minutes.
      `),
    },
  ],

  talkOnTheNews: [
    {
      lines: L(`
        You know you're all over the internet? Your face, I mean. Well. Someone's face.
        I'm not one to judge. I'm just saying the news has been judging.
        You've got the same nose as the guy on the six o'clock bulletin. Exact same nose.
      `),
    },
  ],

  shoutGunWarn: [
    {
      lines: L(`
        Gun! Gun! Everyone get down!
        Down on the ground! He's armed!
        Run! Through the back! Go!
        He's pointing it at us! Get down!
        Stay away from the door!
        Behind the counter! Everyone!
      `),
    },
  ],

  shoutWarnOthers: [
    {
      lines: L(`
        Everyone into the back! Shut the door!
        Get down! Don't let him see you!
        Out the side door! Quietly! Go!
        Turn the lights off! Off!
        Under the counter! There's room! Get under!
      `),
    },
  ],

  survivorCryOut: [
    {
      lines: L(`
        Help! Please! Is anybody out there?
        We need an ambulance! Lots of ambulances!
        Somebody! Please! He's dying!
        Where are the police? Why is nobody coming?
        Please, someone, I can't stop the bleeding!
        Don't go! Stay with me! Stay with me!
      `),
    },
  ],
};
