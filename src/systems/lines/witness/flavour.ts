/**
 * More of the witness situations, fitted to who is speaking and where: Westgate's British voices,
 * Palm Crest's polished ones, the docks and the Wharf, the Strip at night, by job (nurses, cabbies,
 * mechanics, journalists, security guards, retirees...), by age and temper, and the wildcards.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const FLAVOUR: Bank = {
  stuntWow: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Blimey! Did you see that?
        Bloody hell, he went sideways!
        Did you clock that? Right round the bollards!
        That's not legal. That can't be legal. Brilliant, though.
        Cor! He nearly had the postbox!
        Absolute nutter! Did you see him go?
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Did you see that? On OUR street?
        Darling, did you see that? Through the hedge!
        He just drifted past the country club. I need to sit down.
        That's coming out of the residents' fund, I can tell you.
        Is this a film shoot? Nobody told the association about a film shoot.
      `),
    },
    {
      when: { district: ['harbor', 'strip'] },
      lines: L(`
        Yo! You see that?! Off the kerb and everything!
        That's the most action this street's seen since the pier fire!
        Whoa! He nearly took out the bait stand!
        Ha! Look at the cops trying to keep up!
        That boy can drive! Wrong side of the law, but he can drive!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Did you see the lights? Did you see how fast that was?
        Who's doing that at this hour? Did you see it?
        Sparks! There were actual sparks!
        My whole window lit up blue and red. Did you see that?
      `),
    },
    {
      when: { job: ['cabbie', 'courier', 'mechanic'] },
      lines: L(`
        Did you see that line he took? I've been driving twenty years and I couldn't do that.
        Handbrake turn at that speed? On this camber? He's either a genius or dead soon.
        That's a clutch kick. I know a clutch kick when I hear one.
      `),
    },
    {
      when: { job: 'wildcard' },
      tier: 'good',
      lines: L(`
        I taught him that! I didn't, but I could have!
        Ten out of ten! The judges are unanimous! The judges are me!
        That's how I'd drive if they gave me my licence back!
        Did you see that? Of course you did. Everyone did. History, baby!
      `),
    },
  ],

  chaseNarrate: [
    {
      when: { district: 'westgate' },
      lines: L(`
        He's legging it towards the river! The police are right on him!
        Look at that! Half the Met... half the police in the city behind one car!
        He's going the wrong way round the square!
        Mind the zebra crossing! Oh, he's gone straight over it!
        He's heading for the clock tower! Somebody tell them!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        He's going through the villas! The police are going through the villas!
        Not on the boulevard! The roses! Oh, the roses!
        That's the third police car past my gate! The third!
        He's heading for the lake road! Someone call the gatehouse!
      `),
    },
    {
      when: { district: ['harbor', 'coral'] },
      lines: L(`
        He's going for the docks! He'll lose them in the containers!
        He's heading for the water! Is he going to jump it?
        Look at him go down the quay! Somebody tell the harbour patrol!
        He's going along the beach road! Flat out!
      `),
    },
    {
      when: { district: ['downtown', 'heights'] },
      lines: L(`
        He's cutting through downtown! In the middle of the day!
        He went down the avenue! Right through the lights!
        He's heading for the towers! They'll lose him between the towers!
        Look, he's on the wrong side of the avenue! Everybody move!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        The {colour} one! He's still in the {colour} {car}! Look at the police chasing a {car}!
        He's on {street}! {colour} {car}! He's going to hit the junction!
        Look, the {car}! It's still going! Heading {heading}!
        He just went past in a {colour} {car} doing about a hundred!
        Over there! The {colour} {car}, going {heading}! Somebody tell the cops!
        {colour} {car}, three cop cars behind it, all going {heading}!
      `),
    },
    {
      when: { job: 'journalist' },
      lines: L(`
        I need a photographer. I need a photographer right now. That's tomorrow's front page.
        Pursuit, {district}, {colour} {car}, heading {heading}. Got it. Got all of it.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        And he's coming round the final bend! The crowd goes wild! I am the crowd!
        He's going {heading}! I'd go {heading} too, honestly! Great choice!
        Go on, my son! No, wait, I'm supposed to be against crime! Go on anyway!
      `),
    },
  ],

  shoutKilled: [
    {
      when: { district: 'westgate' },
      lines: L(`
        He's shot him! He's actually shot him!
        Someone ring for an ambulance! Quickly!
        Oh my God, he's killed him! Get the police!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Dear God! Dear God in heaven!
        Murder! Police! Somebody fetch the police!
        Oh, the poor soul! The poor soul!
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yo! He just killed him! He just killed him!
        Bro, is he dead? Is he actually dead?
        Run! Everybody run! I'm not joking!
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You animal! You absolute animal!
        Somebody grab him! Don't let him walk away!
        What's wrong with you?! He wasn't doing anything!
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I'm a nurse! Let me through! Somebody keep pressure on that!
        Clear the space! I need to get to him!
        Don't move him! Don't anybody move him!
      `),
    },
    {
      when: { job: 'security' },
      lines: L(`
        Everybody back! Back away from him!
        Get behind the barrier! Now! Move!
        Shooter! I've got a shooter! Clear the area!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Hey! HEY! That's not okay! Even I know that's not okay!
        No no no! We don't do that here! Not on my street!
      `),
    },
  ],

  shoutGunWarn: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Get down! He's got a shooter!
        Everybody in the pub! Get in the pub!
        Down! Get your heads down!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Gun! Get inside! Lock the gates!
        Get away from the pool! Inside, now!
        Somebody call security! He's armed!
      `),
    },
    {
      when: { job: ['teacher', 'parent'] },
      lines: L(`
        Kids, inside! Inside! Don't run, just go!
        Get the children away from the windows!
        Everyone with a child, go! Go now!
      `),
    },
    {
      when: { job: 'security' },
      lines: L(`
        Armed man! Everybody behind the wall!
        Clear the entrance! Go out the side!
        Stay down until I say! He's still armed!
      `),
    },
  ],

  shoutRecognise: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Oi! That's him! That's the bloke!
        It's him! From earlier! Somebody ring the police!
        I know you! Don't pretend I don't!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        That's him! That's the man from earlier! Call the patrol!
        You have some nerve coming back to this neighbourhood!
        Somebody alert the residents' association! He's back!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        That's him! My eyes aren't what they were, but that's him!
        You! I never forget a face! Never!
        Young man! I saw what you did! Don't you walk away from me!
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yo, that's him! That's literally him!
        Bro, it's the guy! It's the guy from before!
        That's him! I've got him on my phone from earlier!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        It's you! My old nemesis! Well. Nemesis from this morning.
        I'd know that walk anywhere! Guilty walk! Very guilty walk!
      `),
    },
  ],

  shoutCarTheft: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Oi! That's not your motor!
        Stop, thief! He's nicking a car!
        Get out of that car, you toerag!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Excuse me! That vehicle is not yours!
        That's Mr. Ashworth's car! Get out of it this instant!
        Security! Someone's stealing a car on the drive!
      `),
    },
    {
      when: { job: 'mechanic' },
      lines: L(`
        Hey! I just serviced that {car}! Get out of it!
        That {car}'s got a dodgy gearbox, you won't get far! Oi!
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Get out of that car before I drag you out!
        You think you can just take it? Come here!
        Thief! I'm coming for you!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Hey! I was going to steal that one! Kidding! STOP, THIEF!
        That's a terrible car to steal! Take a better one! No, don't!
      `),
    },
  ],

  shoutRunOver: [
    {
      when: { district: 'westgate' },
      lines: L(`
        He's run him over! He's run him over!
        Ambulance! Somebody ring for an ambulance!
        Stop the car! You've hit someone, you maniac!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh, heavens! He ran right over him!
        Somebody help! A man's been struck!
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        Don't move him! His neck! Watch his neck!
        I'm a nurse! Let me get to him! Somebody call it in!
      `),
    },
  ],

  shoutCrash: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Ooh, that's done it!
        Blimey, he's written that off!
        That'll need more than a bit of tape!
      `),
    },
    {
      when: { job: ['mechanic', 'cabbie'] },
      lines: L(`
        That's the radiator gone! I can smell it from here!
        Axle's bent! That's not driving anywhere!
        Airbags went off! He'll have burns on his arms!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Bonk! Ha! Bonk!
        That's not how you park! I've seen worse. Not much worse.
      `),
    },
  ],

  shoutPavement: [
    {
      when: { district: 'westgate' },
      lines: L(`
        It's a footpath! A footpath!
        Get off the pavement, you lunatic!
        Mind the pram! Mind the pram!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I nearly lost my shopping! Are you mad?
        In my day we drove on the road!
      `),
    },
    {
      when: { job: ['dogwalker', 'parent'] },
      lines: L(`
        My dog! You nearly hit my dog!
        There are children on this pavement! Children!
      `),
    },
  ],

  shoutCopWreck: [
    {
      when: { age: 'young' },
      lines: L(`
        Bro! He sent that cop car into orbit!
        That's going on everyone's story tonight!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        He hit a police car! On purpose! What is this city coming to?
        The poor officers! Somebody see if they're all right!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Police car down! Repeat! Police car down! I'm not a cop, I just like saying it!
      `),
    },
  ],

  survivorCryOut: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Somebody ring for help! Please! He's bleeding!
        Help! Help us! Is anyone there?
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I need towels! Clean towels! Anything!
        Somebody hold this! Press here! Hard! Harder!
        I've got a pulse! I've got a pulse on this one! Get an ambulance!
        Come on! Breathe! Breathe for me!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Help! Somebody help an old woman! There are people dying!
        Lord, have mercy. Somebody come. Please somebody come.
      `),
    },
  ],

  witnessCallCar: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Hello, police? Yes, a {colour} {car}, just driven off. Plate begins {plate}.
        It's a {colour} {car}. Going {heading}. Driving like a right lunatic.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Hello? Is this the police? A {colour} {car}. I wrote down {plate} on my shopping list.
        A {car}, dear. {colour}. I don't know which way. {heading}, I think. Towards my sister's.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yeah, a {colour} {car}, plate's like {plate} something. I'm literally filming it.
        It's a {car}. A {colour} {car}. No, I'm not joking. Going {heading}.
      `),
    },
  ],

  witnessCallDescribe: [
    {
      when: { district: 'westgate' },
      lines: L(`
        He's wearing a {shirt}. Walking towards the high street. Please hurry.
        {shirt}. Bold as brass. Going {heading}. He's got a {weapon}.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        A {shirt}, dear. I remember because it's such a terrible colour.
        He's got a {weapon}. A real one. I saw it with my own eyes. {heading}.
      `),
    },
  ],

  copRadioChase: [
    {
      when: { district: ['harbor', 'coral'] },
      lines: L(`
        Suspect heading for the docks in a {colour} {car}. Seal off the quay.
        He's on the beach road, {colour} {car}. Harbour units, stand by.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Suspect's in Westgate, {colour} {car}, heading {heading}. Watch the bridges.
        Westgate units, {colour} {car} coming your way down {street}.
      `),
    },
    {
      when: { minStars: 4 },
      lines: L(`
        All units, all units. {colour} {car}. Use of force authorised.
        SWAT is rolling. Suspect vehicle {colour} {car}, heading {heading}. Do not engage alone.
        Suspect is considered extremely dangerous. {colour} {car}, partial {plate}.
      `),
    },
  ],

  copStepOut: [
    {
      when: { minStars: 3 },
      lines: L(`
        You're surrounded! Step out of the car with your hands up!
        Driver! You have nowhere left to go! Out!
        Do not reverse! Step out of the {car}! Now!
      `),
    },
  ],

  talkSawChase: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Was that you in the chase? Tearing round the square? Mental, that was.
        You nearly had the bus stop. And the people at it.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        You drove through my neighbour's hedge. It took him nine years to grow that hedge.
        We don't have chases in Palm Crest. We have tennis. Please leave.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        You! The driver! I want to learn! Teach me! No? Fine. I'll teach myself. In my head.
        I saw your whole chase. Gave it four stars. Ha. Four stars. Get it?
      `),
    },
    {
      when: { job: ['cabbie', 'courier'] },
      lines: L(`
        I drive these streets twelve hours a day. I've never seen anyone take that corner that fast.
        You cut me up on the avenue, mate. I'd say something, but, you know. The police.
      `),
    },
  ],

  talkSawCarTheft: [
    {
      when: { district: 'westgate' },
      lines: L(`
        I saw you nick that motor. Don't think I didn't.
        That was Mrs. Okonjo's car. She's had it fifteen years.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        You took a car from a driveway in Palm Crest. Do you know what the cameras here are like?
        That {car} belongs to a judge, you know. A judge.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        I saw you take that {car}. Bold. Terrible colour, but bold.
        You stole a car! I once stole a shopping trolley. We're basically colleagues.
      `),
    },
  ],

  talkSawKilling: [
    {
      when: { age: 'old' },
      lines: L(`
        I saw you, young man. I'm old, not blind.
        I've buried friends. I never watched one being killed. Until today.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, I saw you. I literally saw you do it. I'm not okay.
        I keep replaying it. I don't want to, but I keep replaying it.
      `),
    },
    {
      when: { job: 'journalist' },
      lines: L(`
        I was across the street. I take notes for a living. I took notes.
        You know I'm going to write this, right? Every word.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I tried to help him. There was nothing to do. You made sure of that.
        I've got his blood on my sleeves. I tried. I really tried.
      `),
    },
  ],

  survivorFew: [
    {
      when: { district: 'westgate' },
      lines: L(`
        You've killed him. You've actually killed him. In here.
        I'll not say a word. On my life. Just go.
      `),
    },
    {
      when: { job: 'security' },
      lines: L(`
        I'm the guard. I'm supposed to stop this. I froze. I just froze.
        My radio's on the floor. I'm not reaching for it. I'm not.
      `),
    },
    {
      when: { job: ['barista', 'chef', 'bartender', 'retail'] },
      lines: L(`
        I served him his coffee two minutes ago. Two minutes.
        I was wiping the counter. I'm still holding the cloth. Look.
        He tipped me. He always tipped me. Every day.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        It's the middle of the night. There was nobody else. Just us. And now just me.
        I was closing up. I was literally turning the sign round.
      `),
    },
  ],

  survivorMany: [
    {
      when: { district: 'westgate' },
      lines: L(`
        You've killed them all. All of them. In the middle of the afternoon.
        I'll not scream. I'll not scream, I promise. Just let me be.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        This doesn't happen here. This doesn't happen in Palm Crest.
        Take my watch. Take my car keys. It's the grey one outside. Just take them.
      `),
    },
    {
      when: { job: 'security' },
      lines: L(`
        I had one job. One job. And I hid under the counter.
        Don't shoot. I'm just the guard. They don't pay me enough for this. Nobody pays enough.
      `),
    },
    {
      when: { job: ['barista', 'chef', 'bartender', 'retail'] },
      lines: L(`
        They were all my regulars. Every one of them. I knew all their orders.
        I'm still holding the tray. I don't know how to put it down.
      `),
    },
    {
      when: { job: 'preacher' },
      lines: L(`
        I've prayed for this city every morning. Every morning. And still.
        May God have mercy on them. On all of them. Even, I suppose, on you.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        It's three in the morning. Who does this at three in the morning?
        The lights are still buzzing. That's all I can hear. The lights.
      `),
    },
  ],

  survivorHurt: [
    {
      when: { age: 'old' },
      lines: L(`
        I've a weak heart, young man. You nearly finished it.
        At my age you don't bounce back from a fright like that.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, you shot at us! Actual bullets! At actual people!
        There's a hole in my hoodie. My new hoodie. You put a hole in it.
      `),
    },
  ],

  clerkKnowsRobbery: [
    {
      when: { shop: ['gunstore', 'pawn'] },
      lines: L(`
        Heard there was a hold-up nearby. Just so we're clear, everything in here is loaded except the till.
        I've got a lot of friends behind this counter. Metal ones. Just saying.
      `),
    },
    {
      when: { shop: ['diner', 'club'] },
      lines: L(`
        We're card only today. Something about a robbery nearby. Don't ask me.
        The boss says no cash in the drawer till they catch that guy. So. Card?
      `),
    },
  ],

  shoutYouBleeding: [
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        That's arterial! Sit down! I mean it, sit down!
        Hold it above your heart! Hospital, now!
      `),
    },
  ],

  newsSpotted: [
    {
      when: { job: 'journalist' },
      lines: L(`
        That's him. That's our lead story.
        I need a picture of him. Somebody give me a camera.
      `),
    },
  ],
};
