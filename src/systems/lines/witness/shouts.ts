/**
 * Unprompted shouts: what people call out on their own, across the street, about what they just saw
 * you do or what they remember (witnessMemory.ts shoutKeyOf), and about how you look right now.
 * Shouts carry further than muttered barks (talkRun.ts SHOUT_RANGE). Short and loud.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const SHOUTS: Bank = {
  shoutKilled: [
    {
      lines: L(`
        He shot him! He just shot him!
        Oh my God! Oh my God, he's dead!
        Somebody call the police! He killed that man!
        Run! He's shooting, everybody run!
        He's killing people! He's killing people!
        No! No no no no!
        Did you see that? He just shot someone!
        Get away from him! Get away!
        Somebody help! There's a man down!
        Call nine-one-one! Somebody call it in!
        He's got a gun! He's shooting!
        She's not moving! She's not moving!
        Get down! Get down on the ground!
        What did you do? What did you DO?
        Murder! Somebody! Murder!
        Hide! Hide behind the cars!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        {victim}! He shot {victim}!
        No! {victim}! Get up! Get up!
        He shot {victim} with a {weapon}! Somebody stop him!
        That's {victim}! That's {victim} on the ground!
        He's got a {weapon}! He just killed someone with a {weapon}!
        He killed the cop! He shot the officer!
        Man down on {place}! Somebody's been shot on {place}!
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Everybody down! Down behind the counter!
        Not in my shop! Oh God, not in my shop!
      `),
    },
  ],

  shoutGunWarn: [
    {
      lines: L(`
        Gun! He's got a gun!
        Get down! He's still shooting!
        Everybody down! Down!
        Run! Don't look, just run!
        He's reloading! Go! Go now!
        Get behind something! Anything!
        Watch out, he's turning this way!
        Get the kids inside! Get them inside!
        Stay low! Stay low and crawl!
        Don't run towards him! The other way!
        He's still armed! Keep your heads down!
        Somebody lock the doors!
        Move! Get out of the street!
        Everybody scatter! Scatter!
        He's not done! He's not done!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        Get down, he's got a {weapon}!
        He's got a {weapon}! Everyone get away from the windows!
        That's a {weapon}! Get inside! Get inside now!
        Watch the {weapon}! He's swinging it round!
        Guy in the {shirt}! He's armed! He's got a {weapon}!
        He's heading {heading} with a {weapon}! Keep away from him!
      `),
    },
  ],

  shoutWarnOthers: [
    {
      lines: L(`
        Everyone out the back! Out the back, now!
        Get in the storeroom! Lock it from the inside!
        Down! Everyone down behind the counter!
        Fire exit! Use the fire exit!
        Stay on the floor! Don't let him see you!
        Through the kitchen! Go through the kitchen!
        Under the tables! Get under the tables!
        Don't stand up! Whatever you do, don't stand up!
        Somebody get the door shut! The back door!
        Get away from the windows!
        Crawl! Crawl to the back!
        Into the toilets! Barricade it!
        Mind the glass! Keep going!
        Hold hands, stay together, out the back!
        Nobody move! Nobody make a sound!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        He's got a {weapon}! Everybody out the back!
        Get out of {place}! Out the back way, now!
        He's already shot {victim}! Run!
      `),
    },
  ],

  shoutRecognise: [
    {
      lines: L(`
        That's him! That's the guy!
        Hey! I know you! I saw what you did!
        It's him! Somebody call the police, it's him!
        I'd know that face anywhere! That's him!
        You! Yeah, you! I saw you!
        Look, there! That's the one from earlier!
        Don't let him get away! That's him!
        He's back! Can you believe it? He's back!
        That's the man! The man I told them about!
        I remember you! Don't think I don't!
        Somebody get a picture of him! That's him!
        It's him, I swear it's him!
        He's walking around like nothing happened!
        You've got some nerve showing your face round here!
        That's definitely him. Same walk. Same everything.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        That's him, the guy from {place}!
        You! From {place}! I saw you at {place}!
        Hey! That's the one who did {place}!
        It's the guy in the {shirt}! From {place}!
        That's him, the {shirt}! I told the police about that {shirt}!
        That's the guy who took the {colour} {car}!
        He's the one who ran that man over! On {place}!
      `),
    },
  ],

  recogniseCar: [
    {
      lines: L(`
        That's the car! That's the stolen car!
        Hey! That's not your car! I saw you take it!
        It's him! In the car he nicked!
        That's the one! Somebody get the plate!
        Stop that car! It's stolen!
        You've still got it! You've still got the car!
        I watched you steal that car! Thief!
        Look, it's the car from earlier! He's still driving it!
        Somebody call it in! The stolen car's right here!
        Oi! Give that car back!
        Still joyriding, are we?
        That's the car they were looking for!
        He's still in it! Cheeky sod!
        There he goes again! In the stolen car!
        Didn't even change the plates! Unbelievable!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        That's the {colour} {car}! The stolen one!
        That {car}! He stole that {car} from right outside my door!
        It's the {colour} {car}! Plates start {plate}! That's the one!
        The {colour} {car}'s back! Somebody call the police!
        Hey! That {car} belongs to the man at number nine!
      `),
    },
  ],

  shoutCarTheft: [
    {
      lines: L(`
        Hey! That's not your car!
        Stop! Thief! He's stealing that car!
        Oi! Get out of that car!
        Somebody stop him! He's taking the car!
        That's somebody's car, you can't just take it!
        Hey! Hey! I'm calling the police!
        He's nicking a car! Right in front of everyone!
        Car thief! Car thief!
        Whose car is that? It's not his!
        Somebody get the owner! Quick!
        He broke the window! He's in!
        Get out of there! I'm watching you!
        Stop him! He's driving off!
        Is anybody seeing this? He's stealing a car!
        Not again! Every week on this street!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        He's taking the {colour} {car}!
        Hey! Get out of that {car}! It's not yours!
        Somebody! He's stealing a {colour} {car}!
        That's my neighbour's {car}! Get out of it!
        Stop! The {car}! He's in the {car}!
        Plates {plate}! The {colour} {car}! Somebody remember that!
        He's off in the {car}! Heading {heading}!
      `),
    },
  ],

  shoutRunOver: [
    {
      lines: L(`
        You hit her! You just hit her!
        He ran him over! He didn't even stop!
        Oh my God! He went right over him!
        Stop the car! You hit someone!
        Somebody call an ambulance! Someone's been hit!
        He drove right into them!
        Maniac! You could've killed him!
        He's not getting up! He's not getting up!
        Get his number! Get his number!
        You didn't even brake! You didn't brake!
        He was on the crossing! He was on the crossing!
        Hit and run! Hit and run!
        Somebody help him! He's in the road!
        Don't move him! Don't move him!
        He did it on purpose! I saw him!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        The {colour} {car}! It hit him! It's getting away!
        He ran that man down in a {car}! Heading {heading}!
        Get the plate! {plate}! It starts {plate}!
      `),
    },
  ],

  shoutCrash: [
    {
      lines: L(`
        Whoa! Did you see that?
        Oh! That's got to hurt!
        Is he okay? Is anyone in there okay?
        What an idiot! Look at that!
        He's totalled it! Completely totalled it!
        Ooh! Somebody's insurance just went up!
        Are you alive in there?
        Learn to drive, you lunatic!
        That was insane! Did you see how fast he was going?
        He hit it head-on! Head-on!
        Somebody check on him!
        Watch out, there's glass everywhere!
        There goes his bumper!
        You can't drive like that round here!
        Oh my days. That noise.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        He just wrapped a {colour} {car} round a pole!
        That {car}'s done for! Look at the front of it!
      `),
    },
  ],

  stuntWow: [
    {
      tier: 'good',
      lines: L(`
        Did you see that?!
        Did you SEE that?!
        Whoa! Whoa! Did you see that?
        No way! Did that just happen?
        He went sideways! Fully sideways!
        He was in the air! He was actually in the air!
        That was so close! He nearly took us out!
        Are you seeing this? Is anyone filming?
        He's flying! Look at him go!
        How did he make that corner? How?
        That was like a film! That was exactly like a film!
        He nearly hit me! He nearly hit me and I don't even care, that was amazing!
        Oh my God, the police are never catching that!
        Somebody tell me you got that on video!
        The smoke! Look at the smoke off his tyres!
        That's not driving, that's ballet!
        I felt the wind off that! I felt it!
        He's lost them! He's actually lost them!
        Unbelievable! Did you see the cops' faces?
        That was the craziest thing I've ever seen!
      `),
    },
    {
      lines: L(`
        Did you see that? The {colour} {car}! Sideways!
        A {car}! He did that in a {car}!
        That {colour} {car} just flew! It flew!
        Did you see that {car}? Did you see it?
        He drifted that {car} round the corner like it was nothing!
        Look at that {car} go! Heading {heading}!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Good heavens! Did you see that?
        In all my years! In all my years!
        Lunatic! Absolute lunatic! But by God, he can drive.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        BRO! Did you see that?!
        That's going viral! That's so going viral!
        Send it! He sent it!
      `),
    },
  ],

  chaseNarrate: [
    {
      lines: L(`
        There he goes! The police are right behind him!
        He's getting away! Look at him go!
        It's a chase! A real police chase!
        Here come the cops! Out the way!
        He's not stopping! He's not stopping for anything!
        Get off the road! Get off the road, he's coming!
        Look at all the police cars! How many is that?
        He's heading for the bridge!
        He went that way! Down there!
        Somebody tell the police he's turning!
        He's going to crash! He has to crash eventually!
        Mind the kids! There's a chase coming through!
        Look at the speed on him! That's mad!
        There's a helicopter and everything!
        He's losing them! He's actually losing them!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        He's in a {colour} {car} heading {heading}!
        {colour} {car}! He's going {heading}!
        It's a {colour} {car}! He's turning onto {street}!
        He's in a {car}! A {car}, of all things!
        That {colour} {car}! Plates start {plate}! Heading {heading}!
        He's on {street} in a {colour} {car}! Going {heading}!
        Look, the {colour} {car}, with all the police behind it!
        He's in the {car}! The {colour} one! He's going {heading}!
        Police! He went {heading}! In the {colour} {car}!
        A {colour} {car}, going like a rocket down {street}!
      `),
    },
  ],

  shoutPavement: [
    {
      lines: L(`
        It's a pavement! Not a road!
        Get off the pavement, you maniac!
        Watch out! He's on the pavement!
        Jump! Jump out of the way!
        People walk here! People walk here!
        Are you blind? This is for walking!
        He nearly hit the pram! The pram!
        Get back on the road!
        You'll kill somebody up here!
        Move! Move! He's coming up the pavement!
        Look out, he's mounting the kerb!
        Not on the pavement! Are you insane?
        He's driving where people walk!
        Somebody take his licence away!
        That's the pavement, genius!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        Get that {car} off the pavement!
        A {colour} {car} on the pavement! Run!
      `),
    },
  ],

  shoutCopWreck: [
    {
      lines: L(`
        He took out a police car!
        Oh my God, he wrecked the cop car!
        Did he just ram the police? Did he really?
        The police car's flipped! It's on its side!
        He smashed straight into the cops!
        Officer down! Somebody check the officers!
        He's taking on the whole police force!
        That cop car's done! Totally done!
        Is the officer okay? Is he moving?
        You can't do that to the police! You can't!
        He's mad! He's completely mad!
        They're going to throw everything at him now!
        He just knocked a police car off the road!
        That's going on the news! That's definitely going on the news!
        Smoke! The police car's smoking!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        The {colour} {car} rammed the police car!
        He hit the cops with a {car}! A {car}!
      `),
    },
  ],

  shoutHeliLost: [
    {
      lines: L(`
        The helicopter's lost him!
        Look, the chopper's going the wrong way!
        Ha! He's lost the helicopter!
        Where did he go? The helicopter doesn't know either!
        The spotlight's searching! He's gone!
        They can't find him! Look at that light going round!
        He lost them! Even the helicopter lost him!
        That chopper's circling like it's lost its keys!
        He went under the trees and that was it!
        The helicopter's looking in completely the wrong place!
        Gone! Vanished! Like a magic trick!
        They'll never find him now!
        The light's on the wrong street!
        Even from up there they can't see him!
        He's beaten the helicopter! Who beats a helicopter?
      `),
    },
  ],

  shoutPoliceCar: [
    {
      lines: L(`
        That's not a cop! That's not a real cop!
        Who's driving that police car?
        Hey! That's a stolen police car!
        Since when do cops drive like that?
        Look at him! In a police car! He nicked a police car!
        Officer? You're no officer!
        He's got the lights going and everything!
        Where's your uniform, then?
        That's the guy they're chasing! In their own car!
        The cops are chasing a cop car! What is happening?
        That police car's got no police in it!
        Is that allowed? It can't be allowed!
        Somebody call the police. About the police car.
        He stole the cops' car! The nerve!
        Pull over! Ha! Pull yourself over!
      `),
    },
  ],

  shoutYouOnFire: [
    {
      lines: L(`
        You're on fire! You're on fire!
        Stop, drop and roll! Roll!
        Get on the ground! Roll!
        Somebody get water! He's on fire!
        Your jacket's burning!
        Put it out! Put it out!
        He's burning! Help him!
        Roll, man, roll!
        Get it off! Get the jacket off!
        Is anyone got a blanket?
        Fire! He's on fire!
        Don't run! Running makes it worse!
        Oh God, the smell!
        Get to the water! There's water over there!
        Somebody throw something on him!
      `),
    },
  ],

  shoutYouBleeding: [
    {
      lines: L(`
        Hey! You're bleeding! You're bleeding a lot!
        You need a hospital, mate!
        Somebody help him, he's hurt!
        You're leaving a trail of blood!
        Sit down before you fall down!
        Are you okay? You're limping badly!
        That's a lot of blood!
        You need an ambulance!
        Press on it! Press on the wound!
        Who did that to you?
        Don't walk on it! Sit down!
        You're white as a sheet!
        Have you been shot? Have you actually been shot?
        Somebody call him an ambulance!
        Mate, you're dripping!
      `),
    },
  ],

  newsSpotted: [
    {
      lines: L(`
        Isn't that the guy from the news?
        I swear that's him. From the news.
        Don't stare. But I think that's the man from the bulletin.
        He looks just like the one on telly.
        I've seen him somewhere. The news, I think.
        Is that... no. Is it?
        That's the face from the evening news.
        My cousin sent me a clip. I think that's him.
        Keep walking. I think that's the guy everyone's talking about.
        Famous face. Not the good kind of famous.
        That's the one, isn't it? From the paper?
        I've seen that jacket on the news.
        They said he looked normal. He looks normal.
        I'm not saying it's him. But it's him.
        Should we tell someone? Is that him?
      `),
    },
  ],

  clerkKnowsRobbery: [
    {
      lines: L(`
        I heard what happened down the road. Just so you know, there's nothing in my till.
        We've got a new rule. Hands visible at the counter. Thanks.
        Everyone's on edge today. Somebody held up a shop nearby. You didn't hear?
        Camera's working, by the way. Just so you know. Everyone should know.
        Oh. It's you. Uh. What can I get you? Anything. Anything at all.
        My cousin works where the robbery was. He's still shaking.
        Drawer's on a timer now. Can't open it even if I wanted to.
        Don't take this the wrong way, but could you keep your hands where I can see them?
        Rough day round here. Somebody hit a shop with a gun. Can you believe it?
        I'm keeping the counter between us. Nothing personal.
        You look like someone they described on the scanner. Probably nothing.
        We've all had a message from head office. About a robbery. About a man.
        Can I help you? Please say yes and then buy something small.
        The panic button's right here. Not that I'd need it. Right?
        Heard about the hold-up? Nasty business. The police are everywhere.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        Did you hear about {place}? Somebody robbed {place}. My mate works there.
        After what happened at {place}, the owner's put in a second camera. Hi.
        You're not... you weren't at {place} today, were you? No. Course not.
      `),
    },
  ],
};
