/**
 * More shouts: what people call out on their own as it happens, when they see you again, and at how you
 * look right now. Fitted to who's shouting (age, job, district, time) and what happened (weapon, car,
 * place, victim).
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const MORE_SHOUTS: Bank = {
  shoutKilled: [
    {
      lines: L(`
        Oh God, he's not getting up! Somebody do something!
        He just walked up and shot him! Just like that!
        Everybody get back! There's a body! Get back!
        Is he breathing? Someone check if he's breathing!
        I saw it! I saw the whole thing! He killed him!
        Don't let him leave! Somebody get a look at him!
        Call an ambulance! No, call everyone! Call everyone!
        Stay down! Don't let him see you looking!
        Oh no, oh no, there's blood everywhere!
        That man's dead! He's dead, he shot him dead!
        Get the kids away! Don't let them see!
        Somebody's been killed! Right here, right now!
        He didn't even say anything! He just did it!
        Help! Help! There's been a shooting!
        Lady, get down! Get down, he's still there!
        Everybody inside! Lock it! Lock everything!
        I can't look. Tell me he's moving. Tell me he's moving!
        What is wrong with you? What is WRONG with you?
        Get away from the windows! He's right outside!
        Officer! We need an officer! Anyone!
        That was a person! That was a person!
        Somebody film him! Get his face! Get his face!
        Back inside, everyone! He's got a gun!
        No! Not here! Not on our street!
        Someone hold her hand! Don't let her be alone!
      `),
    },
    {
      lines: L(`
        He shot {victim}! He shot {victim} in the street!
        {victim}! Can you hear me? {victim}, stay with me!
        It's {victim} from the flats! Somebody get {his} family!
        {victim}'s down! He shot {him} with a {weapon}!
        That's {victim}! I know {him}! Oh God, I know {him}!
        He walked up to {victim} and fired. Like {he} was a target. Like a target!
        Get the {weapon} off him! Somebody get the {weapon}!
        Two people saw that! Three! We all saw you shoot {victim}!
        He shot the clerk! In {place}! He shot the clerk!
        Somebody call it in! Shooting on {place}! A man's dead!
        {count} people! He's killed {count} people!
        Somebody tell {victim}'s mother. Oh God, who's going to tell {his} mother?
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oh my God, he's shot him! Someone ring nine-nine-nine! Ring anyone!
        Bloody hell! He's killed him! He's actually killed him!
        Get back! Get back inside the pub! Now!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Somebody help that poor man! I can't kneel down! Somebody kneel!
        Lord have mercy, he's shot that man!
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, he just killed him! He actually killed him! I'm not okay!
        Is this real? Tell me this isn't real! He's not moving!
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I'm a nurse! Let me through! Everybody let me through!
        Nobody move him! Get me something to press on the wound!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Somebody turn the lights on! There's someone lying in the road!
      `),
    },
  ],

  shoutGunWarn: [
    {
      lines: L(`
        Gun! Gun! Everybody away from him!
        He's pointing it this way! Down!
        Don't make eye contact! Just get down!
        Through the back! Go out through the back!
        Get under the tables! Under the tables!
        He's coming this way with it! Move!
        Behind the car! Everyone behind the car!
        He's got a gun and he's walking! He's still walking!
        Keep your hands where he can see them!
        Don't run straight! Zigzag! Zigzag!
      `),
    },
    {
      lines: L(`
        That's a {weapon}! Get back, get way back!
        Guy with the {weapon}! Don't go near him!
        He's carrying a {weapon} like it's a shopping bag! Get away!
        The {shirt}! The one in the {shirt}! He's got a {weapon}!
        Watch out, he's got a {weapon} and he's headed {heading}!
      `),
    },
  ],

  shoutWarnOthers: [
    {
      lines: L(`
        Out the back door! Everybody out the back!
        Stay down behind the counter! Don't stand up!
        There's a fire exit by the toilets! Go!
        Get in the storeroom and lock it! Now!
        He's at the front! Everyone to the back!
        Don't run past him! Wait! Wait till he turns!
        Crawl! Stay on your stomach and crawl!
        Keep quiet! Don't let him hear you!
        In the kitchen! There's a back door in the kitchen!
        Grab the kids and get in the toilets!
        Under the tables! Make yourselves small!
        Push the shelf in front of the door!
        Hands off your phones! He'll see the light!
        Somebody hit the alarm! The red button! Under the till!
        He's reloading! Out! Everybody out now!
        Stay away from the glass! Stay away from the glass!
      `),
    },
    {
      lines: L(`
        Get out of {place}! Out! Out the back!
        He's got a {weapon}! Get down behind the counter!
        Everybody in {place}, get to the back!
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Behind me! Behind the counter, all of you!
        The stockroom's open! Everybody in the stockroom!
      `),
    },
  ],

  shoutRecognise: [
    {
      lines: L(`
        Hey! It's you! I know you!
        I'd know that walk anywhere! That's him!
        Oi, everybody, it's that one! That's the one from before!
        Look who it is! The man himself!
        You've got a nerve showing your face round here again!
        Somebody call the police! The guy's back!
        Wait, wait, that's him! From earlier! I'm sure of it!
        Don't you dare come near me! I know what you did!
        Hey! I saw you! Don't think I didn't see you!
        It's him again! Lock the doors!
        I remember you! I remember everything about you!
        You came back? Why would you come back?
        Excuse me, everyone? That's the guy. The guy. Yes, him.
        That face! I'll never forget that face!
        Back again, are we? Back to finish the job?
        Is that him? It's him! It's definitely him!
        Mister, I saw you! I'm telling everyone I saw you!
        Hey! You! Get off this street!
        Keep walking, you! We know who you are here!
        Mum! Mum, it's that man from before!
        I knew you'd come back. They always come back.
        Look at him, walking around like nothing happened!
        Oh no. No no no. Not him. Not again.
        Heads up, everyone! It's the guy from earlier!
        Don't make eye contact! It's him, I swear!
        I'm calling them right now! I'm dialling, look!
        Hey! I gave them your description and here you are!
        You're the one! I'd bet my life on it!
        I told them you'd be back! Didn't I say?
        Stay where I can see you! I'm watching you!
      `),
    },
    {
      lines: L(`
        That's the guy from {place}! Somebody stop him!
        You! You were at {place}! Don't pretend!
        It's him from {place}! In the {shirt}!
        That's the {shirt}! Same {shirt}! It's him!
        He's still wearing the {shirt}! Can you believe it?
        That's the one with the {weapon}! From {place}!
        Same {weapon}! Same guy! Somebody call it in!
        He's heading {heading}! The guy from {place}!
        You're the one from {place}! I was there! I saw you!
        Everybody, that's the man from {place}! In the {shirt}!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I may be old but my eyes work fine! That's him!
        Young man! Yes, you! I know exactly who you are!
        I'm writing down your description again! You're not getting away twice!
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yo, that's literally him! I'm filming! I'm filming you!
        No way, it's actually him! Someone get the police on the phone!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oi! That's him! That's the bloke from before!
        Oh, you've got some brass neck coming back here, mate!
      `),
    },
    {
      when: { district: ['strip', 'harbor'] },
      lines: L(`
        Yeah, I see you! Everybody on this block sees you!
        You think nobody remembers? Everybody remembers!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        Excuse me! I'm calling the neighbourhood watch! And the police! In that order!
        You're not from around here! I remember you very clearly!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        It's my nemesis! I didn't know I had one! It's YOU!
        I remember you! I remember everybody! Ask me about anybody!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        I can see you under that light! Don't think the dark hides you!
      `),
    },
  ],

  recogniseCar: [
    {
      lines: L(`
        That's the stolen car! The one off the news!
        Hey! That car's not yours! I saw you take it!
        That's the car from earlier! Somebody get the plate!
        Stop! That car belongs to someone!
        He's still driving it around! The nerve!
        It's the car! It's the same car!
        Look, he's got the stolen one! Right there!
        Write down the plate! Quick, somebody!
      `),
    },
    {
      lines: L(`
        That's the {colour} {car}! The one he took!
        Plate {plate}! That's the one! That's the stolen {car}!
        You're still in the {car}? You took that off this street!
        The {colour} {car}! I'm calling it in again!
        He's driving the {car} back past us! Unbelievable!
        That {car}'s been reported! I reported it! Me!
        Same {colour} {car}! Going {heading}!
        That's Mrs. Patel's {car}! You give that back!
        Starts {plate}! I wrote it on my hand! Look! {plate}!
        It's the {car}! He's not even hiding it!
      `),
    },
  ],

  shoutCarTheft: [
    {
      lines: L(`
        That's someone's car! Hey! That's someone's car!
        Stop! Get out of there!
        He's broken into it! He's in! He's in!
        Somebody stop him! He's taking it!
        Oi! The alarm's going! He's nicking it!
        That's not your car, mate!
      `),
    },
    {
      lines: L(`
        Hey! The {colour} {car}! He's taking the {colour} {car}!
        Get out of that {car}! It's not yours!
        Plate {plate}! Everybody remember, {plate}!
        He's in the {car}! He's driving off in the {car}!
      `),
    },
  ],

  shoutRunOver: [
    {
      lines: L(`
        He hit him! He just drove right into him!
        Stop the car! Stop the car, you maniac!
        Someone's under the car! Get the car off him!
        He didn't even slow down! He didn't even slow down!
        Oh my God, he went flying! Did you see that?
        Help! A man's been hit! He's in the road!
        Don't move her! Don't move her neck!
        Hit and run! Get the plate! Get the plate!
        He did that on purpose! I saw him turn!
        Somebody stop the traffic! There's someone lying there!
        Is she conscious? Someone talk to her!
        The green man was on! The green man was on!
      `),
    },
    {
      lines: L(`
        The {colour} {car}! He hit him with the {colour} {car}!
        It was a {car}! Plate {plate}! Somebody write that down!
        He's driving off in the {car}! Going {heading}! Stop him!
        {colour} {car}! Get the plate, {plate}, something!
        He ran her down in a {car}! A {car}!
      `),
    },
  ],

  shoutCrash: [
    {
      lines: L(`
        Whoa! He's smashed it! He's totally smashed it!
        Is anyone hurt? Is anyone in there hurt?
        Oh, that's a write-off! That's a total write-off!
        There's smoke! Get away from it, there's smoke!
        He's hit the wall! He's actually hit the wall!
        Someone check the driver! Is he moving?
        Get back! It might catch fire!
        That's going to cost someone a fortune!
        He came round that corner way too fast!
        He's still trying to drive it! It's got three wheels!
        Look at the bumper! It's in the middle of the road!
        Oh, there goes the lamppost! There goes the lamppost!
      `),
    },
    {
      lines: L(`
        The {car}'s wrecked! He's wrecked the {car}!
        That {colour} {car}'s folded like a deckchair!
        He put the {car} into the wall! Somebody help!
        Look at the state of that {car}! Is he alive in there?
        Oh, the poor {car}! It was a nice {car}!
      `),
    },
  ],

  stuntWow: [
    {
      lines: L(`
        Oh, come on! Did you see that? Did anybody else see that?
        He went sideways! The whole way round! Sideways!
        He just missed the bus! By nothing! By nothing!
        That was insane! Do it again! No, don't!
        He's flying! That car's flying!
        He got all four wheels off the ground! All four!
        How is he not dead? How is he not dead?
        Look at the smoke off those tyres!
        Ten out of ten! I mean, terrible! But ten out of ten!
        He threaded it between the van and the lamppost!
        Did you get that? Tell me somebody got that on camera!
        Oh my days, that was close! That was so close!
        I felt the wind off that! I felt the wind!
        That cop nearly had him! Nearly! And then whoosh!
        He's a lunatic! A very skilled lunatic!
        He drifted that! In the rain! Who does that?
        Oh, he's lost it! No he hasn't! No he hasn't!
        Whoa, whoa, whoa! He landed it! He actually landed it!
        I'm never driving again. What's the point? I'll never do that.
      `),
    },
    {
      lines: L(`
        Did you see the {colour} {car} go sideways? Did you see it?
        A {car}! A {car} can't do that! I didn't know a {car} could do that!
        That {colour} {car} just jumped the junction!
        The {car} nearly clipped the police car and then just slid away!
        Look at the {colour} {car} go! Look at it go!
        That {car} was airborne! The whole {car}!
      `),
    },
  ],

  chaseNarrate: [
    {
      lines: L(`
        Here they come! Here they come again!
        He's coming back round! He's doing a lap!
        Look at all of them! There's a whole line of them!
        He just went through a red! A proper red!
        The police are right behind him! Right on him!
        Go on, get him! Get him! Oh, he's gone.
        That's the fourth time round the block!
        Where's he even going? He's going in circles!
        Here comes the helicopter! Look up!
        Everybody off the road! He's coming through!
        Did they lose him? No, there he goes!
        Every cop in the city's on this street!
        He's going the wrong way up the one-way!
        Ooh, they nearly boxed him in! Nearly!
        He's not stopping for anything! Not for anything!
        Mum! Come to the window! There's a car chase!
        They're putting a roadblock up! Watch this!
        There goes another one! How many are there?
        He's cutting through the petrol station! Through it!
        Somebody tell him the bridge is up! No, it's not. Never mind.
        He's pulling away! Look, he's pulling away from them!
        This is better than TV! Way better!
        The sirens! Can you hear how many sirens?
        He took the corner on two wheels! Two!
        They're nose to tail! He can't get away now!
      `),
    },
    {
      lines: L(`
        It's the {colour} {car}! Going {heading}!
        {colour} {car} on {street}! With the cops on it!
        He's turned {heading}! The {car}'s gone {heading}!
        That {car} again! The {colour} one! Still going!
        The {car}'s heading {heading} with three cop cars on it!
        Plate {plate}! I got it! I got the plate!
        The {colour} {car}'s going down {street}! Down there!
        The {car}'s coming this way! Get back from the kerb!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Blimey, here he comes again! Mind the post box!
      `),
    },
  ],

  shoutPavement: [
    {
      lines: L(`
        Get off the pavement! People walk here!
        He's on the pavement! Everybody against the wall!
        Watch the pram! Watch the pram!
        Oi! That's for feet! That's for FEET!
        He's driving where we walk! He's actually driving where we walk!
        Get in a doorway! He's coming down the pavement!
        The café tables! He's going through the café tables!
        Look out! He's mounting the kerb!
        Is he blind? It's a pavement! There's people on it!
        Somebody get the dog! He's coming!
        He just took out the bins! All of them!
        I had to jump in the bushes! In the bushes!
      `),
    },
    {
      lines: L(`
        The {colour} {car}'s on the pavement!
        Get that {car} off the footpath!
        A {car} on the pavement! On the pavement!
        The {colour} {car} nearly took my legs off!
        That {car} just went through the bus shelter!
        Watch out! {colour} {car} coming down the walkway!
      `),
    },
  ],

  shoutCopWreck: [
    {
      lines: L(`
        He's smashed the police car! He's smashed it!
        The cop car's flipped! Somebody help them out!
        Oh my God, he rammed the police! He rammed them!
        Is the officer okay? Is anyone checking the officer?
        That police car's done! It's totally done!
        He's taking them out one by one!
        The cop car's in the window of the shoe shop!
        There's steam coming out of the police car!
        He spun them! He spun the cop car round!
        Officer down! I mean, the car's down! The officer's okay!
        That's going to be a long report, officer!
        He just T-boned the police! Into the lamppost!
        The siren's still going! It's on its roof and the siren's still going!
        They're climbing out the window! Are they okay?
        He's not stopping! He's going for the next one!
        That's three police cars! Three!
        Somebody get the officers away from it!
      `),
    },
    {
      lines: L(`
        The {colour} {car} rammed the police!
        He used the {car} like a battering ram!
        That {car}'s got police paint on the front now!
      `),
    },
  ],

  shoutHeliLost: [
    {
      lines: L(`
        The helicopter's going the wrong way! He's not there!
        They've lost him! The helicopter's lost him!
        Look, the searchlight's just wandering about!
        The chopper's circling! It doesn't know where he is!
        Ha! He's gone! The helicopter can't see him!
        Up there! It's looking down the wrong street!
        The light's on the park! He's not in the park!
        They've got the light on a bin! A bin!
        He's slipped them! Even the helicopter!
        All that money on a helicopter and it can't find one bloke!
        The chopper's going round and round! He's long gone!
        They're shining the light on us! We didn't do anything!
        Where did he go? Even the helicopter doesn't know!
        Oi! Up there! He went the other way!
        That helicopter's wasting its time! He's under the bridge, probably!
        The light's on my roof! Get it off my roof!
        They've lost him in the tower blocks! The towers!
        The helicopter's hovering over nothing! Over a car park!
        Look at it, sweeping about! Like a lost torch!
        He's beaten the helicopter! Who beats the helicopter?
        Somebody tell them he went under the overpass!
        The helicopter's leaving! They've given up!
        It's hovering over the lake now! Why the lake?
        The light keeps landing on my washing! My washing!
        The searchlight's going the opposite way! Somebody wave!
        It's gone dark up there! They've switched the light off!
        They've lost him! The pilot looks furious! I can tell!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        The beam's sweeping the whole block! He's not in it!
        It's lit up the whole street and still can't find him!
      `),
    },
  ],

  shoutPoliceCar: [
    {
      lines: L(`
        That's not a cop! That's not a cop in that police car!
        He's stolen a police car! A police car!
        Since when do cops wear that?
        Hey! That's a police car! You're not police!
        Look at him with the siren! He's having the time of his life!
        That guy stole a cop car! Somebody tell a cop!
        He's in a police car and he's being chased by police cars!
        Oh, that's bold. That is very bold.
        He's using the lights! He's actually using the lights!
        Everybody pulled over for him! They think he's a cop!
        That police car's got the wrong guy driving it!
        Where's the officer? What did you do with the officer?
        I've seen everything now. A crook in a cop car.
        He's flashing his blues at people! The cheek!
        That's a stolen police car! I'm calling the police! The other police!
        Look at him in the cop car! He's not even wearing a seatbelt!
        Is that legal? That can't be legal!
        He waved at me! From the police car! He waved!
        The radio's still going in there! Can you hear it?
        Hey, Officer Nobody! Where's your badge?
        That's the most wanted man in the city, in a police car!
        Oh, now he's got a siren too. Great. Brilliant.
        The cops are chasing their own car! Ha!
        Stop! Police! Ha, no, I'm just kidding, you're the one in the police car!
        I've always wanted to do that. Not saying I would. Wanted to.
        He took a police car. A police car! From the police!
        There goes the police car. Driven by the criminal. Normal day.
      `),
    },
  ],

  shoutYouOnFire: [
    {
      lines: L(`
        Your back's on fire! Stop, drop and roll!
        You're burning! Somebody get water!
        Fire! Fire! The man's on fire!
        Roll on the ground! Roll!
        Take your jacket off! Take it off!
        Somebody get a blanket! He's on fire!
        Get in the fountain! Jump in the fountain!
        Is there an extinguisher? Anyone got an extinguisher?
        Mate, your sleeve! Your sleeve's on fire!
        Your hair! Your hair's smoking!
        Stop running! You're fanning it!
        Pat it out! Pat it out with your hands!
        Oh God, he's on fire and he's still walking!
        Somebody throw your coffee on him!
        Whoa! You're literally on fire right now!
        Somebody call the fire brigade! For him!
        There's a hose by the garage! Over there!
        He's smoking! Like, actually smoking!
        You're on fire! Do you know you're on fire?
        Get down! Get down and roll, you idiot!
        Get that jacket off before it melts on you!
        Water! Anybody got water?
        He's on fire and he's still got the gun out!
        Use your shirt! Smother it!
        Oh, that smell. That's a person burning. Help him!
        Somebody spray him with the drinks fridge! Anything!
        His legs are on fire! His legs!
      `),
    },
  ],

  shoutYouBleeding: [
    {
      lines: L(`
        You're bleeding everywhere, mate. You need a hospital.
        You're leaving a trail. You know that, right? A trail.
        Is that your blood? That's a lot of blood.
        Sit down on the kerb before you keel over, mate.
        You need stitches. You need a lot of stitches.
        Somebody get this guy a bandage!
        Hey, you're limping bad. Do you want me to call someone?
        Don't drip on my shop floor, please.
        You look like you've been through a meat grinder.
        Keep pressure on it! Press on it!
        You're grey. You've gone grey. That's not good.
        I'm not touching you. But I'll call an ambulance. Want an ambulance?
        Oh, that's nasty. That's really nasty.
        Is that a bullet hole? In your arm? That's a bullet hole!
        You're bleeding through your clothes.
        I'd get that looked at. Like, right now.
        You're going to pass out. I can see it. You're going to pass out.
        Hospital's that way. Wend General. Go. Go now.
        Mate, I've seen less blood at a butcher's.
        You've got blood on your face. Is it yours? Is it someone else's?
        Lean on the wall. Lean on the wall and breathe.
        Here. Take my scarf. Tie it tight. Tighter.
        Whatever happened, you lost. You definitely lost.
        You're limping like my grandad. And he's ninety.
        I'm a first-aider. Stop moving. Stop moving and let me look.
      `),
    },
  ],

  newsSpotted: [
    {
      lines: L(`
        Is that him? From the news? It can't be. It looks like him.
        I swear that's the guy off the telly last night.
        Don't stare. I think that's the bloke from the news.
        That's him. That's the guy from the chase. I'm sure of it.
        He looks just like the sketch. Doesn't he? A bit?
        Mum would freak out. That's the guy off the six o'clock news.
        I think I've seen him on the front page. Page four, maybe.
        Shh. That's him. The one they're talking about.
        No, it can't be. He'd be in jail. Wouldn't he?
        He's got the same face as the man from the news. Exactly the same face.
        Should we say something? We shouldn't say something.
        If that's him, I'm getting a selfie. Carefully. From over here.
        He's shorter than on TV. They always are.
        It's him or his twin. Either way I'm crossing the road.
        Bet he gets that all the time. People staring.
        Look natural. Look natural. He's from the news.
        I'm texting my sister. "Guess who's at the bus stop."
        I knew I recognised that jacket. It's the jacket off the news.
        That's the guy they called a public menace. He's buying gum.
        Oh my God, it's actually him. He's just walking around.
        He looks so normal. Doesn't he look normal? That's scary.
        They said he was dangerous. He's eating a sandwich.
        Don't point! Never point! I'm not pointing!
        Famous people round here now. Famous for the wrong things.
        I wonder if he gets recognised in the supermarket.
      `),
    },
  ],

  clerkKnowsRobbery: [
    {
      lines: L(`
        I know who you are. Everyone on the block knows by now.
        Word gets around fast, you know. We all have each other's numbers.
        I've already pressed the button under the counter. Just so you know.
        I've got nothing in the till. It's all card now. Every bit of it.
        My cousin works at the other place. He told me all about you.
        You're the one from the robbery. I've seen the tape. Everyone's seen the tape.
        The safe's on a timer. I can't open it even if I wanted to.
        If you're here to shop, shop. If you're here for the other thing, the camera's on.
        We've got a picture of you on the staff noticeboard. Not a nice one.
        Please don't. I've only just started here.
        I'll serve you. I'm watching your hands, but I'll serve you.
        You're not getting a loyalty card. Sorry. You're just not.
        The owner says if you come in I'm to give you nothing and smile. So. Smiling.
      `),
    },
    {
      lines: L(`
        You did {place}, didn't you? They sent us your picture.
        The guy from {place} told me what you look like. Exactly what you look like.
        After {place}, we put a panic button in. It's very close to my foot.
        I heard about {place}. They say you were polite. Be polite here too.
        My mate at {place} hasn't been back to work since. Since you.
        Everyone's talking about {place}. You know that? Everyone.
        {place} was cleaned out in under two minutes, they said. Not here.
      `),
    },
  ],
};
