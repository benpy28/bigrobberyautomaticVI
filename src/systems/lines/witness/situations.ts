/**
 * New witness situations (witnessMemory.ts shoutKeyOf / talkKeyOf): people calling to their own people
 * when it kicks off, gunfire with nobody hit, a mugging / cash-machine robbery / pickpocketing seen, and
 * you running past or hiding while wanted.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const SITUATIONS: Bank = {
  shoutFamily: [
    {
      lines: L(`
        Dani! Get away from the window! Now!
        Mum! Get inside! Lock the door!
        Leo, come here! Leave the bike! Leave it!
        Sammy! Sammy, where are you? Answer me!
        Get the kids in! Get them in the bathroom!
        Rosa! Down! Get down behind the wall!
        Tommy, inside! I don't care about the ball! Inside!
        Babe, stay in the car! Don't get out! Don't get out!
        Grandad! Come in off the step! Now, please!
        Nico! Put your phone down and get in here!
        Maya, take your brother and go upstairs! Go!
        Honey, call the police! Call them now!
        Jess! Shut the shop! Pull the shutter down!
        Everybody in the house! Everybody! Close the curtains!
        Ana, don't look! Just walk! Hold my hand and walk!
        Dad! Leave the shopping! Leave it in the boot!
        Kev! Get the dog! Get the dog and get inside!
        Lily, stay under the table! I'm coming! Stay there!
        Marco! Your sister! Where's your sister?
        Sweetheart, we're going home. Right now. Don't run. Just walk fast.
        Ollie! Off the trampoline! Inside! I mean it!
        Priya, ring me back! Ring me back, there's shooting!
        Benny, get away from the front! Go to the back room!
        Sofia! Come here! Come here and don't let go of me!
        Jamie, inside now! No questions! Inside!
        Carla! Close the gate! He's out here!
        Hey, Ricky! Get your head down! Off the balcony!
        Everyone off the street! Mama, inside! Please!
        Max! Max! Here, boy! Come on! Good boy, inside!
        Nana, stay in your chair! Don't go near the door!
        Ellie, phone your mum and tell her you're staying here tonight!
        Theo! Stop filming and get inside! Theo!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Harry! In! Now! Don't argue with me, just get in!
        Oi, Siobhan! Get back in the pub! There's a nutter out here!
        Mum! Come away from the window! Come away!
      `),
    },
    {
      when: { district: ['harbor', 'strip'] },
      lines: L(`
        Yo, Dee! Get inside! It's popping off out here!
        Junior! Off the corner! Off the corner right now!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Arthur! Arthur, come in off the porch! Arthur, your hearing aid! Arthur!
        Margaret, call the police! No, the other button! The other button!
      `),
    },
    {
      when: { job: 'parent' },
      lines: L(`
        Kids! Into the car! Seatbelts! Heads down! Now!
        Get behind me, both of you! Behind me!
      `),
    },
    {
      when: { job: 'dogwalker' },
      lines: L(`
        Biscuit! Pepper! Come! Both of you, come! Heel!
      `),
    },
  ],

  shoutShotsFired: [
    {
      lines: L(`
        Was that a gunshot? That was a gunshot!
        He's shooting! He's shooting in the street!
        Everybody down! He fired!
        He shot at the sky! Who shoots at the sky?
        He just fired that thing in the air!
        Shots fired! Somebody call it in! Shots fired!
        He shot the window out! The whole window!
        Was anyone hit? Is everyone okay?
        Get down! He's firing!
        Those were warning shots! He's warning us!
        He's shooting at nothing! He's shooting at nothing!
        That was a gun! That wasn't a car! That was a gun!
        Nobody move! Nobody do anything stupid!
        He shot the sign! He shot the shop sign!
        The bullet hit the wall! Right there! Right next to me!
        He's just firing! Into the air like it's a party!
        Everyone okay? Shout if you're hit!
        Oh God, he fired! I heard it go past!
        He blew out the bus shelter! The glass is everywhere!
        Stop shooting! There are people here!
        He shot the car! The parked car! He shot it!
        Go, go, go! Before he aims at people!
        Did he hit anyone? Tell me he didn't hit anyone!
        Bang, bang, just like that! On a Tuesday!
        Get your heads down! He's not done!
        My ears! He fired right by me!
        Somebody tell me that was fireworks. Please. Tell me.
        He fired into the ground! There's a hole in the pavement!
        Shots fired on {street}! Somebody call!
        He shot out the streetlight! Someone get a torch!
        Everyone stay low! He's waving it around!
      `),
    },
    {
      lines: L(`
        He's firing a {weapon}! Into the air!
        That's a {weapon}! He's shooting it off like a toy!
        The guy in the {shirt} just fired! Get away from him!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Bloody hell, was that a shot? That was a shot!
        Someone's firing a gun! In Westgate! In broad daylight!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        That was a gun! I know a gun when I hear one, young lady!
        Fireworks? In this weather? That's no firework.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Hey! Warning shots are for boats! You're not a boat!
        Okay! I'm warned! Consider me thoroughly warned!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Gunshots! At this hour! People are sleeping!
      `),
    },
  ],

  talkSawShots: [
    {
      lines: L(`
        You fired that thing right by my head. My ears are still ringing.
        Nobody got hurt. Lucky. You know that was just luck, right?
        What were you shooting at? There was nothing there. Was there something there?
        The bullet went into the wall above my head. I can show you the hole.
        You shot at the sky. What did the sky do to you?
        I dropped my coffee. Full cup. Because of you.
        I thought I was dead. For about a second, I really thought I was dead.
        You're the one who was shooting earlier. I'd rather you weren't standing here.
        My dog ran off when you fired. If you see a little white dog, that's mine.
        There are kids round here. You know that? Kids. Playing.
        You shot out the window of the launderette. Mrs. Chen's going to go spare.
        I lay flat on the pavement for five minutes. In my good trousers.
        Was that a warning? Because I'm warned. Very warned.
        It went straight through the shop sign. Now it says OPE.
        I've never heard a gun that close. It's so much louder than films.
        The pigeons went up all at once. That's what I'll remember. The pigeons.
        I didn't see what you were shooting at. I'm not sure you did either.
        Everybody screamed. Then everybody was very, very quiet.
        You fired, and then you just looked at it. At the gun. Like you were surprised.
        I'm going to go home and sit in the bath for a bit.
        The bullet's still in the lamppost. Someone should take it out. Not me.
        There's a hole in my umbrella. I wasn't using it. It was in my hand.
        I've decided I didn't see anything. That's easier.
      `),
    },
    {
      lines: L(`
        A {weapon}, in the street. Pointed at nothing. What was that about?
        You fired that {weapon} off like it was a party popper.
        I saw you shoot on {street}. Don't stand near me.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I nearly had a heart attack. I've got a weak heart. It's weaker now.
        Shooting your gun off in the street. Like a cowboy. A badly brought-up cowboy.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        That was so loud. Like, I think I'm actually deaf now. What?
        I got it on my phone. It's just me screaming, though. And the sky.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You fire that near me again and you'll be eating it. I'm serious.
      `),
    },
  ],

  shoutSawMugging: [
    {
      lines: L(`
        He's robbing her! He's robbing that woman!
        Hey! Leave him alone! Leave him alone!
        He's got a gun on her! He's taking her bag!
        Somebody help! That man's being mugged!
        Give it back! That's not yours! Give it back!
        He's taking his wallet! Right in front of everyone!
        Stop! Thief! Stop him!
        He's mugging that old man! Somebody do something!
        Just give it to him, love! It's not worth it! Give it to him!
        Don't fight him! Let him have it!
        He's robbing people in broad daylight!
        Oi! I can see you! We can all see you!
        Get off her! Get off her, you coward!
        He took her phone! He took her phone and her purse!
        Call the police! There's a mugging! Right here!
        Somebody film him! Get his face!
        He pointed a gun at a kid for his wallet! A kid!
        Help! He's robbing people!
        You scumbag! That's somebody's rent money!
        He's running off with it! That way! That way!
        That poor man. Somebody go and help him.
        He's done it again! That's the second one!
        Hey! Somebody! He mugged her!
        I'm calling it in! I'm calling it in right now!
        Shame on you! Robbing people on their way home!
        Get away from her! Leave her alone!
      `),
    },
    {
      lines: L(`
        He's mugging her on {street}! Somebody!
        The guy in the {shirt}! He just robbed that man!
        He's got a {weapon}! Just give him the wallet!
        He's going {heading} with her bag! Stop him!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You should be ashamed of yourself! Robbing people! Your mother would weep!
        Leave that poor girl alone, you hooligan!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oi! He's having her purse! Somebody stop him!
        That's a mugging, that is! Someone ring the police!
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Hey! Pick on someone who can fight back!
        Try that with me, you coward! Go on!
      `),
    },
  ],

  shoutSawAtm: [
    {
      lines: L(`
        He's robbing her at the cash machine! Help!
        He made him take money out! At gunpoint!
        Don't put your PIN in! Run! Run!
        He's emptying the man's account! At the machine!
        Somebody call the bank! Somebody call the police!
        He waited for her to take her cash out! He waited!
        He's taking everything from the cash machine guy!
        That's someone's wages! He just took someone's wages!
        Don't use the machine! There's a man robbing people!
        He's making him do the maximum withdrawal! Help!
        Look! At the cash point! He's got a gun on him!
        Leave her alone! She's only getting cash for the bus!
        He grabbed the notes right out of the slot!
        Get away from the cash machine! He's still there!
        I knew that machine was in a bad spot! I knew it!
        He mugged him at the cash machine! The cash machine!
        Somebody cover the camera! No! Somebody look at the camera!
        He's taking the card too! He's got the card!
        He's robbing people at the machine! In the store!
        Hey! There's cameras on that machine! You're on camera!
        Don't fight him! Just give him the money!
        She was getting her rent out! Her rent!
        He's holding up the cash machine queue! The whole queue!
        He walked right up behind him at the machine!
        Call the police! The cash machine! He's robbing people!
        That poor man was just getting twenty dollars out!
        Oh no, oh no, he's got her at the machine!
        Somebody hit the alarm! He's robbing a customer!
      `),
    },
    {
      lines: L(`
        The guy in the {shirt}! He robbed her at the machine!
        He's got a {weapon} on the man at the cash machine!
        He's going {heading} with the cash! The machine cash!
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Not at my machine! Get away from my customers!
        I'm pressing the alarm! I'm pressing it! Leave him alone!
      `),
    },
  ],

  talkSawMugging: [
    {
      lines: L(`
        I saw you take that man's wallet. I'm not going to pretend I didn't.
        That woman you robbed was crying at the bus stop for half an hour. Just so you know.
        You picked the smallest person on the street. I noticed that.
        You put a gun on a stranger for what, fifty dollars? Was it worth fifty dollars?
        He gave you his wedding ring as well. Did you know that? He offered it. You took it.
        I should have done something. I didn't. I'm not going to do something now, either.
        I saw it from the café window. I've been thinking about it all through my lunch.
        That was my neighbour you robbed. She hasn't come out since.
        You were so casual about it. Like asking someone for the time.
        I'm keeping my hands where you can see them. I've got nothing. Honest.
        That kid you mugged was going to the shop for his gran. He told me.
        I told the police. Everything. Your face, your walk.
        You took her phone. Now she can't call anyone. Did you think about that?
        He's still sitting on the kerb, the man you robbed. Just sitting there.
        I watched you count it. Right there. Didn't even wait.
        People round here look out for each other. Mostly. Not today. Today I just watched.
        What did she have? A purse and a bag of oranges. You took the purse.
        It was the shaking that got me. His hands. When he gave you his wallet.
        I don't carry cash any more. Because of people like you. Because of you, specifically.
        You looked so calm. That's what scares me. You looked like it was a job.
        If you're hard up, there are better ways. There are worse ones too. You picked one.
        I'm walking away now. Slowly. You don't need anything from me.
      `),
    },
    {
      lines: L(`
        That was you on {street}, with the {weapon}. You robbed that old man.
        The {shirt}. I saw it. Everybody on {street} saw it.
        You mugged someone at the cash machine. At the machine! In front of the camera!
        You robbed that lady at {place}. You know they've got her on tape crying?
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        In my day, a man worked for his money. He didn't take it off pensioners in the street.
        I've got four dollars and a bus pass. Don't even think about it.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        That was a mugging! A real one! I've only seen them in documentaries. Low marks for style.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You're the one who robbed that guy. I've been hoping you'd come back this way.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        You robbed someone on our street. Our street. We have a residents' association.
      `),
    },
  ],

  shoutSawPickpocket: [
    {
      lines: L(`
        Hey! He just took your wallet! Check your pocket!
        Pickpocket! That man's a pickpocket!
        Sir! Your wallet! He's got your wallet!
        I saw that! I saw your hand go in!
        Watch your bags, everyone! There's a pickpocket!
        He lifted her phone! Out of her coat!
        Oi! Hands out of other people's pockets!
        Excuse me! He's robbing you! Right now!
        Thief! Somebody grab him! He's a thief!
        Check your pockets, everyone! He's dipping!
        Your purse! Ma'am, your purse! He's got it!
        I saw you! Don't look at me like that! I saw you!
        He took something! Out of the man's back pocket!
        Hold on to your stuff! That bloke's a pickpocket!
        Stop that man! He's got someone's wallet!
        Lady! Your bag's open! He's been in your bag!
        Caught you! Caught you red-handed!
        He's quick! He's really quick! Watch him!
        That's the third one today! Someone stop him!
        Put it back! Put it back right now!
        Ooh, you're good. You're not good enough. I saw you.
        Did you just...? You did! You just took his phone!
        Officer! Anyone! Pickpocket on {street}!
        Help! He's stealing from people's pockets!
        He's dipping wallets on {street}! Watch out!
        Your watch! Mate, he's got your watch!
        Don't let him walk off! He's got your stuff!
        Everybody check your bags! I'm serious! Check!
        I saw the whole thing! He's a professional!
        Hey, you in the {shirt}! I saw that!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Young man! I saw your hand in that gentleman's coat! I saw it!
      `),
    },
    {
      when: { district: ['downtown', 'strip'] },
      lines: L(`
        Tourists, watch your wallets! There's a dipper working the crowd!
        Pickpocket! In the crowd! Hold your bags!
      `),
    },
  ],

  talkSawPickpocket: [
    {
      lines: L(`
        I saw what you did back there. The wallet. Very smooth. Still wrong.
        You're good with your hands. I'll give you that. I'm keeping mine in my pockets.
        She didn't even notice. She's going to get to the till and there'll be nothing.
        I'm keeping my distance. Nothing personal. Actually, it is personal.
        You took his phone right out of his jacket. While he was on it! Almost on it.
        I used to work security. I know that move. The bump and lift. Old as dirt.
        I haven't said anything. Yet. Give me a reason not to.
        Was it worth it? A wallet full of loyalty cards?
        I nearly shouted. I didn't. I don't know why I didn't.
        That poor guy's going to be cancelling cards all afternoon.
        You're in my area of the pavement. Could you be in a different area?
        Everyone round here's wise to it now. They hold their bags in front.
        I watched you circle for ten minutes before you did it. Ten minutes.
        I've zipped everything. Every zip I've got. Just so you know.
        You'd make a good magician. Bad person, good magician.
        That was my aunt's friend. She's very upset. She's told everyone.
        The police are asking around. I haven't said anything. Haven't decided.
        I won't stand next to you at the lights. Don't take it the wrong way.
        You were quick. Not quick enough for me, though. I see everything.
        Her purse had a photo of her son in it. Can she have the photo back?
        You know there are cameras on that corner? Big ones. Everywhere.
        I'd give it back, if I were you. Drop it in a postbox. They send it home.
        You looked so innocent. Like a man waiting for a bus. That's the worst bit.
      `),
    },
    {
      when: { job: ['security', 'retail'] },
      lines: L(`
        I've had my eye on you since the crossing. You've got a tell. I'm not telling you what it is.
        If you come in my shop I'll be standing right behind you. All the time.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Smooth! I'd teach you a better technique but I don't know one. I'm just saying smooth.
        You took his wallet! I took a lollipop from a bank once. We're the same, basically.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Light fingers. My father would have boxed your ears for that.
      `),
    },
  ],

  shoutFleeingPast: [
    {
      lines: L(`
        There he goes! He's running!
        That's him! That's the one they're after!
        He went that way! Officers! That way!
        Watch out! He's coming through!
        Get out of his way! Let him go!
        He's running for it! Somebody stop him! Not me!
        Whoa! Where's the fire, mate?
        He nearly knocked me over! Watch it!
        The police are after him! Look!
        He's heading for the alley! The alley!
        He jumped the fence! He actually jumped it!
        Here he comes! Everyone stand back!
        Run, then! Keep running!
        Stop! Police are looking for you!
        That's the guy off the radio! He's running!
        He's legging it! He's actually legging it!
        Oi! You knocked my coffee! Oh, forget it!
        He's fast! He's really fast!
        Go on, son! Run! Ha! No, I mean, stop him!
        I don't know what he did but he did it fast!
        Out of the way! Runner coming through!
        Is that the guy? That's the guy! He's running!
        Somebody's getting chased! Look!
        He went into the station! The metro!
        He's going for the bridge! Watch the bridge!
        I can't believe it! He ran right past me!
        Mind the pram! Mind the pram, you lunatic!
        He's heading for the back streets!
        He's not even out of breath! Look at him go!
        Is he being chased? Who's chasing him?
        Officers! He's here! He's just gone past!
      `),
    },
    {
      lines: L(`
        He's running {heading}! Somebody tell the police!
        The guy in the {shirt}! He's going {heading}!
        That's the {shirt}! He's going {heading} on foot!
        He went {heading} down {street}! Running!
        He's got a {weapon} and he's running! Get back!
        {shirt}! Going {heading}! That's him!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Slow down! You'll do yourself an injury!
        In my day we walked away from the police! Calmly!
      `),
    },
    {
      when: { job: 'jogger' },
      lines: L(`
        Nice pace! Terrible reason, though! Nice pace!
        You're overstriding! Shorter steps! Oh, never mind!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Run, my friend! Run like the wind! The wind's on your side! Probably!
        I'll hold them off! I won't! But I'll think about it!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oi! Slow down! It's a pavement, not a racetrack!
      `),
    },
  ],

  shoutHiding: [
    {
      lines: L(`
        Hey. Are you hiding behind the bins? You are, aren't you?
        I can see you. Just so you know. Your shoe's sticking out.
        Mum! There's a man crouching in our stairwell!
        You're not very well hidden. I'm just saying. As a neighbour.
        Er, excuse me? Is that the guy everyone's looking for? Hiding in the doorway?
        I won't say anything. Probably. Don't make me change my mind.
        Over here! He's over here! Behind the van!
        Officer! He's hiding! Right here!
        Shh! Don't look! There's a man hiding behind the skip!
        Don't mind me. I'm just taking the bins out. Next to you. Hiding.
        You're crouching in my garden. You know that? My actual garden.
        Psst. The police went that way. Don't ask why I'm telling you.
        Hey! You can't hide in there! That's the recycling!
        I'm going to walk past and pretend I didn't see you. Okay. Walking.
        There's somebody hiding in the shop doorway! Somebody!
        Oh. Hello. You're... in the hedge. Right. Carry on.
        You're shaking the whole hedge. Everyone can see the hedge shaking.
        Your breathing's very loud. For someone hiding.
        There's a man under the stairs! Call the police!
        Are you hiding from them? I'd go further in. They're coming this way.
        Don't make me come over there. Actually, I won't. I'll stay here.
        Is that him? Hiding? Oh God, it's him. It's him!
        You picked a bad spot. Everyone cuts through here.
        I've got kids in this building. You stay right there and don't move.
        I see you behind the car. Don't you dare come any closer.
        You're hiding in a phone box? Who hides in a phone box?
        Please don't hide here. Please. Find somewhere else to hide.
        I've seen the news. You're him. And you're hiding behind my scooter.
        Somebody's hiding in the bushes! Behind the bench!
        I'm calling them. I'm sorry. I'm calling them.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Ooh, hide and seek! I'm very good at this! You're terrible at it!
        You're hiding? Me too! From my landlord! Shove over!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Young man, if you're going to hide in my porch at least wipe your feet.
        I won't tell. I never tell. I didn't tell in nineteen-sixty-eight and I won't now.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, you're hiding? Like, really hiding? This is so wild. I won't post it. Probably.
        Ha, I literally see you. Your bag's sticking out. Want me to stand in front of you?
      `),
    },
    {
      when: { warmth: 'warm' },
      lines: L(`
        Stay low. They just drove past. Give it a minute, then go out the back way.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Who's there? In the dark? I can see you moving! I'm getting a torch!
      `),
    },
  ],
};
