/**
 * New witness situations, part two: the one who saw you hiding, your arrest and your death watched by
 * the street, the stolen car crashed where it was taken, bystanders telling the police which way you
 * went (or lying for you), a parked car smashed, a car on fire, and an officer who knows your face.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const SITUATIONS2: Bank = {
  talkSawHiding: [
    {
      lines: L(`
        You're still here? They went past twice. I'd go now, honestly.
        I haven't told anyone. Don't make me regret it.
        You can't stay in that doorway all night. People live here.
        I saw you squeeze in there. You've got bin juice on your jacket.
        If they ask me, I'm going to tell them. I'm not lying to the police for a stranger.
        You look terrified. Are you terrified? You look terrified.
        I thought you were a bag of rubbish at first. A big one.
        The back of this block comes out by the canal. Just saying. As information.
        Don't talk to me. If they see me talking to you, I'm in it too.
        I won't look at you. I'm looking at my phone. Very interesting phone.
        You picked my building. Out of all the buildings. Mine.
        One of them asked me five minutes ago. I said I hadn't seen anyone. Why did I say that?
        You know they've got dogs? I'm not saying they've got dogs here. They've got dogs.
        I'll give you two minutes. Then I'm calling. Two minutes.
        I'm not your friend. But I'm not their friend either.
        I knew you'd come out eventually. Everyone does. Need the toilet, mostly.
        What did you do? Don't tell me. I don't want to know. A bit. Tell me a bit.
        The helicopter's gone back towards the river. If that helps.
        You can stand up now. Your knees must be killing you.
        This is my smoking spot. I'll share. Just this once.
        There's a cop on the corner. Big one. Tired-looking. He's been there a while.
        I won't say anything. My brother was in your shoes once. Different shoes. Same mess.
        You're dripping on the stairs. Wipe that up before you go.
        You looked so small in there. For a dangerous criminal.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I've seen people hide from the police before. Better than you. Much better.
        Would you like a cup of tea? You look like you need a cup of tea. Then off you go.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Your hiding technique needs work. Next time, be a plant. Be one with the plant.
        I hid from the tax man in a fridge for a whole afternoon. You're doing fine.
      `),
    },
    {
      when: { job: ['unhoused', 'cleaner'] },
      lines: L(`
        That's my spot you were in. It's fine. Nobody looks there. That's why it's my spot.
        Behind the bins is good. Nobody checks behind the bins. I'd know.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Get out of my stairwell before I drag you out and hand you to them myself.
      `),
    },
  ],

  shoutArrested: [
    {
      lines: L(`
        They got him! They finally got him!
        Yes! Lock him up! Lock him up!
        Ha! Not so tough now, are you?
        Somebody's going away for a long time!
        I'm filming this. I'm filming all of it.
        Good! About time! About bloody time!
        Hey, officers, nice work! Really nice!
        That's for my cousin's car, mate!
        Look at him with his hands behind his back! Look!
        Everybody, they got the guy! They got him!
        Bye bye! Enjoy the food in there!
        Don't drop the soap! No, I can't believe I said that. Sorry.
        Is that the one from the news? They've arrested him!
        Wait, is he okay? They're being a bit rough. He's fine. He's fine.
        Oh, he's crying! Is he crying? No, he's just sweating.
        I wouldn't want to be him. Nobody would want to be him right now.
        Read him his rights! Read them loud! I want to hear!
        That's going on my page. Front of my page.
        You can run but you can't hide! Well, you could hide. You just didn't.
        Ha! Didn't get far, did you?
        Hey, cuff him tighter! Kidding! Kidding. Bit tighter, though.
        Finally, some peace and quiet round here.
        Poor guy. I mean, he's a criminal. But poor guy.
        That's what happens! That's what happens when you mess with this city!
        Make sure they've got all the guns off him! All of them!
        Wow. Okay. I didn't expect to see that on my way to work.
        I knew it! I told my wife this morning, they'll get him by lunch!
        Everybody clap! Come on! For the police!
        Hey, criminal guy! Smile! You're on camera!
        Oh, they've put him in the back. Mind his head. Ha. Mind his head.
        See you in ten to fifteen years! Maybe!
        They should give that officer a medal!
        I'm not saying he deserved it. I'm saying he got it.
        That's the most excitement this street's had since the bin strike.
        Is that it? I thought there'd be more of a fight.
      `),
    },
    {
      lines: L(`
        Look at the {shirt}! The {shirt} going in the van! Ha!
        They pulled him out of the {car}! The stolen {car}!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Good. Hard labour, that's what he needs. Hard labour and a proper haircut.
        Officers, you're doing God's work. Now could one of you help me across the road?
        Serves him right. He nearly ran me over last week. Or somebody like him.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Oh my God, I'm going live. Guys, they're literally arresting someone. Right now. Look.
        Free him! Kidding! Unless? No. Kidding.
        This is going to get so many views. Officers, can you turn him a bit? Thanks.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        That's you nicked, sunshine! Off you go!
        Go on, take him away! Proper job, lads!
      `),
    },
    {
      when: { district: ['harbor', 'strip'] },
      lines: L(`
        Man, they got him. Everybody gets got eventually. That's this city.
        Keep your head up, man! Don't say nothing! Get a lawyer!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Unfair! He's innocent! Probably! No, I've no idea! I just like shouting!
        I'll visit you! I won't! But I'll write! I won't write either! Good luck!
      `),
    },
    {
      when: { job: 'journalist' },
      lines: L(`
        Any comment for the paper? Anything at all? How do you feel?
      `),
    },
    {
      when: { warmth: 'warm' },
      lines: L(`
        Go easy on him! He's done! He's not resisting! Go easy!
      `),
    },
  ],

  shoutPlayerDied: [
    {
      lines: L(`
        Oh my God. Is he dead? I think he's dead.
        He's not moving. He's really not moving.
        Somebody call an ambulance! Even for him! Call it!
        That's the guy, isn't it? The one they were after?
        Don't go near him! He might still have the gun!
        Well. That's the end of that.
        Is it over? Please tell me it's over.
        I've never seen someone die before. I didn't want to.
        Good riddance. There, I said it.
        Oh, that's awful. Even after everything, that's awful.
        Somebody cover him up. There are kids around.
        He just dropped. He just went down like that.
        All that running and that's how it ends.
        I feel sick. I feel actually sick.
        Get back! Everybody get back! Let the paramedics through!
        Is anybody going to help him? No? Nobody?
        Somebody check his pulse! I can't! I can't do it!
        He had a mother somewhere, you know. Someone's son.
        It's over! It's over, everybody, it's over!
        I'm going to remember this forever, aren't I?
        Don't film it! Put your phones away! Have some respect!
        He looked surprised. At the end. Did you see? Surprised.
        That's what happens. That's what happens in the end.
        Somebody get a blanket. Just put something over him.
        I'll be honest, I thought he'd get away.
        Wow. Wow. Okay. I need to sit down.
        Everyone stay back. The police will want to see it like this.
        Poor fool. Poor stupid fool.
        His eyes are open. Someone close his eyes.
        That's justice, I suppose. Doesn't feel like it.
        I was rooting for him a little bit. Is that bad? That's bad.
        Somebody call his family. Does anyone know his family?
        He was shooting at everyone and now look. Just look.
        I'm not going to cry. I'm not going to cry over him.
        Can somebody please tell me what just happened?
      `),
    },
    {
      lines: L(`
        That's the {shirt}. That's the guy they were after. He's dead.
        He's still holding the {weapon}. Don't touch it. Nobody touch it.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Live by the sword. That's what my mother used to say. Live by the sword.
        God rest him. Whatever he did. God rest him anyway.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, is he actually dead? Like, actually? This isn't a stunt?
        I can't unsee that. I'm never going to unsee that.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        Let me through. Let me check him. No. No pulse. I'm sorry. He's gone.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Rest in peace, mystery man! You were loud and terrible and I'll miss the noise!
        He's gone! The legend's gone! I didn't know him! But a legend!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oh, the poor sod. Somebody fetch a doctor. Not that it'll do any good.
      `),
    },
  ],

  shoutCrashStolen: [
    {
      lines: L(`
        Ha! He crashed it! Serves you right!
        That's the car he just stole! He's wrecked it already!
        Five minutes! He had it five minutes!
        Look! He's smashed the stolen car! Right where he took it!
        Couldn't even get it round the corner! Ha!
        Karma! That's karma, that is!
        He nicked it and now he's binned it! Brilliant!
        Somebody tell the owner! Actually, don't! Not yet!
        He didn't even get to the end of the street!
        You stole it and you crashed it! Two crimes, one minute!
        That's what you get! That's exactly what you get!
        Oh no. Oh, the poor owner. Look at that.
        That's the car! That's the stolen car! Into the wall!
        Learn to drive before you steal one!
        Ha! He's not getting away in that now!
        Right back where he started! Ha!
        He couldn't handle it! He couldn't handle someone else's car!
        Get him while he's dazed! Somebody! Not me!
        Is he hurt? I hope he's a little bit hurt.
        Officers! The stolen car! It's right here! Crashed!
        Shouldn't have taken it, mate! Shouldn't have taken it!
        That car was fine this morning! Look at it now!
        Back here again! And with a dented bonnet!
        Somebody take a picture for the insurance!
        He's trying to start it again! It's dead, mate! Give up!
        I've seen better getaways from a shopping trolley.
      `),
    },
    {
      lines: L(`
        That's the {colour} {car} he stole! He's crashed it!
        The {car}! He's wrecked the {car} already!
        Plate {plate}! That's it! That's the stolen {car}, crashed!
        He's put the {colour} {car} in the wall! Right outside!
        That {car} was parked right there! And now it's in pieces!
        He's crashed the {car}! The one he just took!
        Oh, the {colour} {car}! The owner's going to cry!
        Somebody tell the {car}'s owner it's back! In bits!
        The {colour} {car}'s smoking! Get away from it!
      `),
    },
    {
      when: { job: 'mechanic' },
      lines: L(`
        That's the {car}'s front axle gone. You won't be driving that anywhere, pal.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Ten points for the theft! Minus a thousand for the parking!
      `),
    },
  ],

  copLostTellWay: [
    {
      lines: L(`
        Officer! He went that way! I saw him!
        He ran past me a minute ago! That way! Towards the alley!
        He's hiding, officer! I'd check the stairwells!
        You're looking for the guy? He went over the fence back there!
        I saw him duck into the building on the corner!
        He was right here! Two minutes ago! He was right here!
        Officer, he went through the car park. On foot. Very fast.
        He's in one of those doorways! I saw him go in!
        He went down by the canal path! I'm sure of it!
        I don't want to get involved, but he went left. Left.
        That way! He's in the back streets! Go, go!
        He's behind the bins! Or he was! Check behind the bins!
        I saw everything, officer. Everything. He went that way.
        He ran into the metro! The steps! Down there!
        Over there! He's hiding in the hedges! Over there!
        Officer, I think he's still in the building. Nobody came out.
        He went towards the park. Through the gate. Running.
        He took his jacket off and went that way! Watch out, he's changed!
        Excuse me, are you after the man with the gun? He went down there.
        He's not far, officer. I heard him breathing. In the doorway.
        He's gone through the shop and out the back! There's a back door!
        I can show you exactly where he went. Follow me. No, don't. I'll point.
        You just missed him! He was here! Seconds ago!
        Officer! Up there! He went up the fire escape!
        He turned the corner by the launderette. You'll catch him if you run.
        He's in the alley! The dead end one! You've got him!
        He went past my window! That way! Didn't even look back!
        I saw him get into a car. A car! At the end of the street!
        Over the wall! He climbed over the wall! Like a monkey!
        Check the bus shelter! He was hiding behind the advert!
      `),
    },
    {
      lines: L(`
        He went {heading}, officer! Right that way!
        {shirt}! He's wearing a {shirt}! He went {heading}!
        He's in a {colour} {car} now! Going {heading}!
        Officer, a {colour} {car}! He took off {heading}!
        He went {heading} down {street}! On foot! Running!
        The guy in the {shirt}? He went {heading}. You can't miss him.
        He had a {weapon}! He went {heading}! Be careful!
        He went {heading} a minute ago, down {street}!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Officer, dear, he went through Mrs. Okafor's garden. She'll be furious.
        I may be old, constable, but I saw him plain as day. That way.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Yo, officer, he went that way! I've got it on video! Wanna see?
        He literally ran right past me! That way! Go!
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Constable! He legged it that way! Down past the chippy!
        He's gone over the bridge, officer! Over the river! I saw him!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Officer! He went that way! Or that way! Definitely one of the ways!
        I saw him! He turned into a pigeon! No! He went down the alley! The pigeon was separate!
      `),
    },
  ],

  copLostCover: [
    {
      lines: L(`
        Him? Never seen him. Must have been somebody else.
        Nobody came this way, officer. I've been here the whole time.
        I think he went the other way. Definitely the other way.
        Sorry, officer, I was on my phone. Didn't see a thing.
        A man running? No. Quiet as anything round here.
        He went towards the docks, I think. Yes. The docks. Far away.
        I wouldn't know, officer. I mind my own business.
        No, I didn't see anybody. Just pigeons. Lots of pigeons.
        Officer, I've been standing here twenty minutes. Nobody.
        He looked like a nice young man to me. But no, I didn't see where he went.
        Have you tried the other side of the river? I'd try there.
        I think he got on a bus. A bus going very far away.
        Don't know, officer. Did you check the station? Lots of trains there.
        I didn't see him. And if I had, I'd have forgotten. Bad memory.
        Hmm? Who? No. No one. Sorry. Can I go?
        He ran up the hill, officer. The big hill. Miles that way.
        I couldn't say, officer. It's all a blur. My glasses, you see.
        Somebody did go past. A woman. With a dog. Very small dog.
        No, I'd remember. I've got a memory like a trap. Nobody.
        There was someone. Tall. Red hair. Nothing like him at all.
        I saw nothing, officer. Nothing at all. Have a nice day.
        You should check the park. Long way off. He'll be in the park.
        I'm not from round here, officer. I don't even know which way is which.
        Can't help you, sorry. I'm terrible with faces. Terrible.
        Oh, he went south. Or east. One of the sideways ones.
        He'd be long gone by now, officer. If there was anyone. Which there wasn't.
        Me? I've been watching the shop window. Look at those shoes. No, nobody.
        Afraid not, officer. Quiet afternoon. Lovely afternoon.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Officer, I'm eighty-one and I can't see past the end of my nose. Nobody went past.
        A young man? Oh, they all look the same to me, dear. No idea.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Sorry, constable. Not a soul. Quiet as the grave round here.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Officer! I saw him! He went into the sky! On a bird! A big one! You'll never catch him!
      `),
    },
  ],

  shoutSmashedCar: [
    {
      lines: L(`
        Hey! That's someone's car! What are you doing?
        Oi! Leave the car alone!
        He's smashing the windows! He's smashing them all!
        That's my neighbour's car! Get away from it!
        Why would you do that? What did the car do?
        Stop! Somebody stop him! He's wrecking it!
        That's vandalism! That's straight-up vandalism!
        The glass! There's glass all over the pavement!
        That car alarm's going to go all night now!
        Hey! That's MY car! That's my actual car!
        He just smashed the windscreen! For no reason!
        Somebody call the police! He's trashing a car!
        You're paying for that! You hear me? You're paying!
        That's a brand new car! It's still got the paper plates!
        Do you know how much a window costs? Do you?
        He's going at the doors now! Stop him!
        Mate! What has that car ever done to you?
        Oh, the poor thing. Look at it. Look at the state of it.
        He's lost it! He's absolutely lost it!
        I'm calling the owner! Somebody find the owner!
        There's a baby seat in there! There's a baby seat!
        That's the third car on this street this month!
        Get away from my van! Get away!
        You think that's funny? Smashing people's cars?
        Everyone's going to wake up to that! Everyone!
        Stop it! It's a car! It's just someone's car!
        The insurance is never going to cover that!
        He's kicking the mirrors off! The mirrors!
        Look at the dents! He's dented every panel!
        Somebody tell the lady at number six! It's her car!
      `),
    },
    {
      lines: L(`
        He's smashing it with a {weapon}! A {weapon}!
        The guy in the {shirt}! He just did that car!
        He shot the car's windows out! With a {weapon}!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Hooligan! Vandal! I'm writing down everything you're doing!
        In my day we respected other people's property! Respected it!
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        That's a very expensive vehicle! I'm calling my security people!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Hey! If you're smashing cars, do mine! It's worth more wrecked! Ask my insurance!
      `),
    },
  ],

  talkSawSmash: [
    {
      lines: L(`
        I saw you go at that car. What was that about?
        That car belongs to a nurse on night shifts. She's going to come out to that.
        You did a number on that windscreen. Took you, what, five hits?
        Bad day? It looked like a bad day.
        There's glass in my shoe from that. I was across the road.
        I called the owner. She's on her way. You might want to not be here.
        It's a car. It's metal and glass. It didn't do anything to you.
        Was it the car alarm? Did the alarm annoy you? It annoys everyone.
        You know there's a camera above the chemist? It got all of that.
        I'm keeping my car in the garage tonight. Because of you.
        That was a nice car. It had a lucky troll on the dashboard. The troll's on the road now.
        You're the one who smashed the car. I'm going to stand over here.
        My brother's car got done like that last year. He cried. A grown man.
        The alarm's still going. You know that? Still going. Everyone's still listening.
        I hope that made you feel better. It made everyone else feel worse.
        Somebody's going to come out to that and think it was personal.
        I've already sent the photo to the owner. And the police. And my mum.
        What a waste. That was a good car. Not anymore.
        If you need to hit something, there's a gym on the corner.
        You smashed the window and then you just looked inside. What were you looking for?
        Every window? Even the little triangle one? That's commitment.
        There's a dog in the car next to it. He's very upset. Just so you know.
        I wouldn't have the energy. Honestly. Every single panel.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You should be ashamed. That car belongs to the vicar. Well, his son. Still.
        I've reported you. To the council as well. They won't do anything, but I've reported you.
      `),
    },
    {
      when: { job: 'mechanic' },
      lines: L(`
        That's a two-day job, that windscreen. And they won't have the part. They never have the part.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You do that to my car and you'll be eating that glass. Just so we're clear.
      `),
    },
  ],

  shoutBurningCar: [
    {
      lines: L(`
        That car's on fire! Everybody get well back!
        It's going to blow! Everyone back!
        Fire! There's a car on fire!
        Get away from it! The tank could go!
        Is anyone in there? Is anyone in the car?
        Somebody call the fire brigade!
        The whole engine's in flames!
        Move your car! Move it before it catches!
        Look at that smoke! It's black! That's bad!
        Don't stand there filming it! Move back!
        It's spreading! The tyres are going!
        Get the kids away from the car!
        There's fuel on the road! Don't step in it!
        It's popping! Hear that? It's popping!
        Somebody get an extinguisher from the shop!
        Back! Back! It's going up!
        Oh my God, the flames! Look how high!
        It's right next to the petrol station! Run!
        The paint's bubbling! Stand back!
        Somebody check there's no one inside!
        It's going to go! I'm telling you it's going to go!
        Get across the road! Further! Further!
        Those cars next to it are going to catch!
        The smoke's coming this way! Cover your face!
        Is there a hose? Anyone? A garden hose?
        Close your windows! The smoke's coming in!
        Get back from the glass! The windows will pop!
        Why's nobody calling the fire engine? I'll call!
        Everyone round the corner! Round the corner, now!
        It's a fireball! It's a proper fireball!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Stand back, all of you! I've seen one of these go up before! It's not pretty!
      `),
    },
    {
      when: { job: ['mechanic', 'construction'] },
      lines: L(`
        That's the fuel line! Get back, it's going to go in about a minute!
        Don't open the bonnet! Never open the bonnet on a fire! Back off!
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Marshmallows! Has anyone got marshmallows? No? Run, then! Run!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        The whole street's lit orange! There's a car on fire!
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        It's raining and the car's still burning! How is it still burning?
      `),
    },
  ],

  copRecogniseYou: [
    {
      lines: L(`
        Hang on. I know you. I never forget a face.
        You look familiar. Very familiar. Have we met? I think we have.
        I was in the car behind you this morning. You were going a lot faster then.
        Funny seeing you walking. Last time you were doing ninety.
        Don't I know you from somewhere? Like, from a chase somewhere?
        I chased you halfway across the city. Don't look at me like you don't know.
        Nothing on you now, is there? Shame. I'll be seeing you.
        You're the one who lost us at the lights. Clever. I'll get you next time.
        I remember that face. Through a windscreen, mostly. At high speed.
        You got lucky last time. I'm just saying. Lucky.
        My sergeant still talks about you. Not nicely.
        Oh, I know you. You put my partner in a hedge.
        Keep it clean, friend. I've got a long memory.
        You're on your best behaviour, I see. Very nice. Keep it that way.
        I'd love a reason. I'm just saying. Give me one reason.
        We meet again. Without the sirens this time.
        It's you. Off-duty face, on-duty memory. Remember that.
        You got away with it. For now. Not forever.
        I spent three hours of overtime on you. I hope you enjoyed it.
        I never caught your name. I caught your plate. Different car now, though, isn't it?
        Walk on. Nothing to see here. But I see you.
        You owe me a wing mirror, by the way. Not that I can prove it.
        You were the one in the helicopter footage. I watched it four times.
        Don't think I don't recognise you just because you're standing still.
        You know you're on a list, right? Not a nice list.
        Morning. Nice day for not being chased, isn't it?
        You and me, we've got history. Short history. Very fast history.
        I'm going to remember this. You, here, today. Writing it down.
        Easy. I'm not doing anything. Yet. I'm just looking at you.
        You've got a very recognisable walk, you know. Work on that.
      `),
    },
    {
      lines: L(`
        Nice {car}. Did you buy this one?
        I know that {shirt}. Saw it from the back of my car for twenty minutes.
      `),
    },
    {
      when: { sex: 'f' },
      lines: L(`
        Well, well. The one that got away. I don't like it when they get away.
        I know exactly who you are. And you know I know. Good.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Give me an excuse. Please. Any excuse. I've been dreaming about it.
        If you so much as jaywalk, you're mine. Mine.
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        Hey. No hard feelings. Well. Some feelings. Stay out of trouble, yeah?
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Afternoon. I've got my eye on you, sunshine. Both eyes. Don't forget it.
      `),
    },
  ],
};
