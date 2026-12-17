/**
 * More of what people say when you talk to (T) or provoke (G) someone who remembers what you did:
 * survivors, witnesses of a killing, a robbery, a car taken, a run-down, a crash, a blast, a chase, and
 * the good side. Fitted to the speaker (age, job, district, temper) where it reads better that way.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const MORE_TALK: Bank = {
  survivorHurt: [
    {
      lines: L(`
        They're still breathing. Both of them. I keep checking. Please let me keep checking.
        You hit her in the shoulder. She's going to be fine. Say she's going to be fine.
        I put my scarf on his leg. That's what you do, isn't it? Pressure. I saw it on TV.
        Nobody died. Do you understand how lucky that is? Because I don't think you do.
        The ambulance is coming. If you're still here when it comes, that's your problem.
        I don't know why you stopped. I'm glad you stopped. Please stay stopped.
        Why did you shoot at us? We were queuing. We were just queuing.
        There's a hole in the wall right where my head was. Right where my head was.
        He's asking for his mum. A grown man. Asking for his mum on the floor of {place}.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I'm a nurse. Let me work. You can stand there, but let me work.
        Through and through, no artery. He'll live. No thanks to you.
        Get me something clean. A towel, a shirt, anything. Then get out of my light.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I was in the war, son. I didn't think I'd hear that sound again in {place}.
        I've had two hip operations and I still got under that table faster than you'd think.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You put a bullet in my friend's leg and you want a chat? Walk away while you can.
      `),
    },
  ],

  provokeSurvivor: [
    {
      lines: L(`
        You want me to beg? I already begged. On the floor. You heard me. Wasn't that enough?
        Go on then. Do it. I'm too tired to be scared any more.
        I'm not playing your game. I'm going to stand here and look at you till they come.
        Is this funny to you? Look at my hands. They're still shaking. Is that funny?
        Don't come any closer. I mean it. I don't know what I'll do but I mean it.
        I'll testify. Every word. I'll be the best witness they've ever had.
        You think I'm scared? I am. And I'm still not moving.
        Please. Whatever you want. There's nothing left in here worth anything.
        I'm going to remember that you laughed. Out of all of it, that.
      `),
    },
    {
      when: { sex: 'f', age: 'adult' },
      lines: L(`
        I have a little girl. I'm going home to her tonight. You are not taking that.
        I'm not crying because of you. I'm crying because I'm angry. There's a difference.
      `),
    },
    {
      when: { sex: 'm', temper: 'hot' },
      lines: L(`
        Put the gun down and say that. Go on. Put it down and say it to my face.
        You're nothing without that thing. Nothing. A little man with a loud toy.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        You don't scare me, I've been dead twice. Technically. Ask the paramedics.
        I've stared down a seagull for a chip. You're a seagull. A big sad seagull.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Oh, very brave. Very brave indeed. Shooting up {place} and then mouthing off. Lovely.
      `),
    },
  ],

  survivorCryOut: [
    {
      lines: L(`
        Is anyone out there? He's gone! He's gone, come quick!
        We need help in here! There's people hurt! Hurry!
        Can somebody hear me? I can't get the door open!
        Help us! Please! He went out the front!
        Somebody bring a first aid kit! Anything!
      `),
    },
    {
      lines: L(`
        Help! {victim} isn't breathing! I don't know what to do!
        Is there a doctor? Anyone? It's {victim}, {he}'s bleeding so much!
        Hold on, {victim}! Hold on, they're coming!
      `),
    },
  ],

  shoutYouKilled: [
    {
      lines: L(`
        Don't you walk past me like you don't know! I saw you!
        That's the one! That's the man from this morning! Somebody stop him!
        You've got some nerve, coming back down this street!
        I'll never forget your face! Never!
        You! You don't get to just walk around! Not after that!
        Everyone look! He's the one who did it! Look at him!
        Murderer! You hear me? I'm saying it so everyone hears!
      `),
    },
    {
      lines: L(`
        You killed {victim}! Right in front of me! And now you're buying a coffee?
        {victim} had kids! Did you know that? {he} had kids!
        That's him! From {place}! He shot {victim}!
        It was you at {place}! {count} people! {count}!
        Look at him with his {weapon}! Same {weapon} he used at {place}!
      `),
    },
  ],

  talkSawKilling: [
    {
      lines: L(`
        I watched you do it. I'm still watching. That's all I can do.
        You didn't even look back at him. Not once. I looked. Someone had to.
        I called it in. I'm not sorry. You'd have done the same. Well. No. You wouldn't.
        My legs aren't working. I want to run and they just aren't working.
        There's no reason good enough. Whatever you were going to say, there isn't.
        I was on the phone to my sister. She heard it. She's still on the line. Say hi. No. Don't.
        It was so quick. That's the part nobody tells you. It's so quick.
        I keep seeing him fall. Like a coat sliding off a hook.
      `),
    },
    {
      lines: L(`
        You shot {victim} like {he} was nothing. {he} wasn't nothing.
        I knew {victim} to nod to. That's all. Now I'll never nod to {him} again.
        A {weapon}. For one person on a pavement. A {weapon}.
        {victim} was walking {his} dog. Where's the dog? Has anyone seen the dog?
      `),
    },
  ],

  talkSawCopKilled: [
    {
      lines: L(`
        That was a police officer. You know what happens now? Everything happens now.
        She had her hand up. She was telling you to stop. That's all she was doing.
        I'm not going near you. Every cop in the city is about to be on this street.
        He was the one who helped me find my car last month. The same one.
        You've killed us all, standing here. They'll come in shooting now.
        I saw his radio light blinking on the ground. Someone kept calling him. Nobody answered.
        There's going to be a funeral with bagpipes. You did that. You'll hear about it.
        I don't even like cops. But that? Nobody deserves that.
        You shot a cop. In daylight. In front of people. Are you trying to get caught?
        He was young. He looked about twelve in that uniform.
        I called it in on his own radio. I didn't know what else to do.
        The other officer was screaming his name. I'll hear that a long time.
      `),
    },
    {
      lines: L(`
        Officer {victim}. That's what it said on the badge. Officer {victim}.
        {victim}. {he} told me {his} name when {he} asked for my ID last week. {victim}.
        You shot {victim} with a {weapon}. The whole department's going to know that by tonight.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        In my day you'd hang for that. I'm not saying I want it. I'm saying it.
        I've lived here sixty years. I've never seen a policeman killed. Not once. Till today.
      `),
    },
    {
      when: { job: ['security', 'construction', 'mechanic'] },
      lines: L(`
        I've got mates on the force. I'm going to have to tell one of them about this. You get that?
        I tried to put pressure on it. There was too much. I'm sorry, I'm talking to you like you care.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Bold move. Terrible move. Worst move I've seen and I once bet my van on a horse called Gravy.
        You know the whole city's coming now? I'd pack a lunch. A big lunch.
      `),
    },
  ],

  talkShotByYouEarlier: [
    {
      lines: L(`
        Eleven stitches. You want to see them? No? Then why are you talking to me?
        I can't lift my arm above my head. I used to play tennis. Used to.
        You don't remember me, do you? I remember you. Every night, I remember you.
        They said I was lucky. Half an inch. I don't feel lucky.
        I've got a fragment in me they decided to leave there. I carry a bit of your day around.
        I'm on painkillers and I can still feel it when you stand that close.
        The hospital food's worse than the bullet, honestly. Almost.
        My dog won't come near me since. I smell like the hospital. He knows.
        You shot me and then walked off like you'd dropped a receipt.
        I'm not going to scream. I already did all my screaming.
        I lost a week of work because of you. A week. Who pays for that?
        You know what the worst bit is? I'd already had a bad day.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Oh, it's you. Come back to finish it? Try it. I'm ready this time.
        I've been waiting to see you again. Funny. Now you're here I just feel sick.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I'm seventy-three and you shot me. Do you know what my grandson said? He said "cool". Cool!
        My hip was bad enough. Now there's a hole in it as well.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        You shot me! It's fine. I'm telling everyone it was a shark. Better story.
        Bullet bounced off my lucky coin. Well. Off my leg. The coin's still lucky though.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        You shot me in the leg outside the chemist's. I've had to cancel my holiday. Cheers for that.
        Six hours in A and E because of you. Six. I read every leaflet they had.
      `),
    },
    {
      when: { district: ['harbor', 'strip'] },
      lines: L(`
        Round here you get shot, you get up, you go to work. Doesn't mean I've forgotten.
        I've been shot before. Not by someone so polite about it. Hi, by the way.
      `),
    },
  ],

  talkSawRobbery: [
    {
      lines: L(`
        I had my milk in my hand the whole time. I'm still holding it. Look. Still holding the milk.
        You were very calm. That's the scary thing. You were so calm.
        The clerk gave you everything. You didn't have to shout like that.
        I've got the receipt for my bread with the time on it. Exact minute you walked in.
        I hid behind the crisps. The crisps. Like they'd stop anything.
        Was that your first time? You looked like it wasn't your first time.
        I thought it was a joke. A prank for one of those videos. Then I saw his face.
        You took the money out of the charity tin too. I saw you. The charity tin.
        I was going to buy a lottery ticket. Didn't seem worth it after that.
        I'm going to be telling this story for years. I'd rather not have the story.
      `),
    },
    {
      lines: L(`
        I've shopped at {place} for nine years. Nine years. I'll have to go somewhere else now.
        You did {place} in what, a minute? Ninety seconds? I counted the tiles on the floor.
        The poor kid at {place} is going to quit, you know. He's only been there a month.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I've been robbed twice in my life and both times it was you. Well, today was you. The other was my ex-husband.
        In my day you'd have worn a stocking on your head, at least. Some effort.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        I was literally filming a review of the new energy drink. You're in the background now.
        My manager's never going to believe I was late because of an actual robbery.
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Three years I've worked this till and nobody's ever pointed one at me. Till you.
        The owner's going to dock my pay. You know that? He'll find a way.
      `),
    },
  ],

  talkMuggedByYou: [
    {
      lines: L(`
        You've got my wallet. My library card's in there. What do you want with my library card?
        There was a photo of my nan in that purse. Keep the money. Can I have the photo?
        You took forty dollars and my bus pass. I walked home. Two miles. In these shoes.
        I've cancelled the cards. So you know. It's just the cash. Enjoy the cash.
        I keep thinking of clever things I should have said. I just said "okay". Okay!
        You held a gun to me over pocket money. Pocket money.
        I've started walking the long way round because of you. Every day. The long way.
        I'm carrying an empty wallet now. Decoy. That's what you've done to me.
        Do you need help? Like, actually? Because there are places. I'm serious.
        I gave you everything and then said thank you. Thank you! Why did I say that?
        My mum told me to just hand it over if it ever happened. So I did. Didn't feel good.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Oh, it's you. You took my wallet. I'd like it back, and I'd like to hit you. In that order.
        I've been looking for you every day. Didn't think about what I'd do when I found you.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You robbed a pensioner. I hope you're proud. I had eleven dollars and a mint.
        My pension comes on Thursday. I suppose you'll be back Thursday.
      `),
    },
    {
      when: { job: ['student', 'skater', 'gamer'] },
      lines: L(`
        That was my rent money, dude. Like, all of it. I'm couch surfing now. Thanks.
        You took my phone. All my notes for my exam were on there. I failed. So, yeah.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Joke's on you, that wallet was full of other people's business cards. I collect them.
        You mugged me! Professional to professional, your grip was weak.
      `),
    },
    {
      when: { district: 'palmcrest' },
      lines: L(`
        You took my wallet on my own street. My own street! We pay for private security!
        My husband says I should have pressed the panic button on my keys. I pressed the boot open.
      `),
    },
  ],

  talkSawCarTheft: [
    {
      lines: L(`
        That car's got a baby seat in the back. Did you check? Is there a baby?
        I watched you do it in about eight seconds. I'm not impressed. I'm a bit impressed.
        The owner came out right after. He just stood there holding his keys.
        You didn't even adjust the mirrors. You just went.
      `),
    },
    {
      lines: L(`
        A {colour} {car}. Of all the cars on this street you took the {colour} {car}?
        That {car} belongs to the lady at number twelve. She's going to cry.
        I told the police. {colour} {car}. Plate {plate}. I'm good with plates.
        The {car} has a dodgy clutch, you know. I hope it stalls on you.
      `),
    },
    {
      when: { job: 'mechanic' },
      lines: L(`
        You crunched the gears pulling out of there. Second gear in that {car} is a delicate thing.
        I service that {car}. Every six months. I know its noises. You're hurting it.
      `),
    },
  ],

  talkSawRunOver: [
    {
      lines: L(`
        You didn't even brake. I listened for brakes. There weren't any.
        He went over the bonnet like a sack of laundry. I can't stop seeing it.
        His shoe came off. It's still in the road. Nobody's picked it up.
        I was waiting at the crossing with him. One second we were waiting. Then.
        You aimed. I saw you aim the car. Don't tell me it was an accident.
        People were screaming at you and you just kept going.
        I've been in this city thirty years and I've never seen anyone hit that hard.
        The bus stopped and everyone got off to help. Everyone but the one who did it.
        I'm a witness now. I never wanted to be a witness to anything.
        I think his leg's broken. They were putting him on a board.
        Do you know what that sounds like? From the pavement? It sounds like a door slamming.
        I've written down everything. The time, the car, the noise.
        There's a dent where he hit. Did you look at it? You should look at it.
      `),
    },
    {
      lines: L(`
        A {colour} {car}. I'll be seeing {colour} {car}s in my sleep.
        You ran her down in the {car} and you're still driving it? Still?
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Forty years I've crossed that road. I'll be taking the underpass now. Thank you so much.
        They used to have a lollipop lady on that corner. Maybe they should get her back.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I held his head straight till the crew came. You don't move a neck. You'd know that if you cared.
        Pelvis, maybe. Ribs for sure. He's young. He might walk again. Might.
      `),
    },
    {
      when: { job: 'parent' },
      lines: L(`
        My kids cross that road to school. Every morning. Every single morning.
        I covered my son's eyes. He still saw. He's asking questions I can't answer.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        Straight through the zebra crossing. The zebra crossing! It's got lights on it!
      `),
    },
  ],

  talkSawCrash: [
    {
      lines: L(`
        That was a very expensive noise. Was it as expensive as it sounded?
        You hit that pole so hard the light came on. In the middle of the day.
        The airbag went off. I saw the white puff. Are your ears ringing?
        I've been sitting here an hour. You're the best thing that's happened.
        Is the car okay? Is the pole okay? I'm asking about the pole, honestly.
        You took the corner like the corner owed you money. The corner won.
        I heard the tyres, then the bang, then a hubcap rolling for ages. Ages.
        There's a bit of your bumper in that hedge. A big bit.
        Everyone's filming. You know that, right? You're going to be online.
        You walked away from that? I wouldn't have walked away from that.
        I was going to cross there. I'm going to cross somewhere else.
        My cousin did the exact same thing. Same pole. He's fine now. Mostly.
        That's the third crash on this corner this month. They need a sign.
        You hit it and then you hit it again. Why did you hit it again?
        The fruit stall's ruined. There's lemons all down the street.
      `),
    },
    {
      lines: L(`
        That {car} had a front end a minute ago. Where's it gone?
        A {colour} {car} into a wall. That's going to be a picture in the paper.
        Nice {car}. Was nice. Was a {car}.
      `),
    },
    {
      when: { job: 'mechanic' },
      lines: L(`
        That's the subframe gone. Trust me. I'd charge you four grand and it'd still pull left.
        Radiator's leaking. See that green? Don't drive far in that.
      `),
    },
    {
      when: { job: ['cabbie', 'courier'] },
      lines: L(`
        Twenty years driving this city, never hit a thing. You've done it in twenty seconds.
        That corner's got a camber. Everyone thinks they can take it. Nobody can.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        In my day cars were built like tanks. You'd have dented the wall.
        I heard it from my kitchen. Dropped a teaspoon in the sink.
      `),
    },
  ],

  talkSawBlast: [
    {
      lines: L(`
        My windows shook. Two streets away, my windows shook.
        I felt it in my chest. Like a second heartbeat. A wrong one.
        There was a car there. Now there's a shape where a car was.
        I still can't hear right out of this ear. What did you say? Don't answer that.
        The smoke went up past the roofs. Black. Like an oil painting.
        All the car alarms went off at once. The whole street singing.
        I saw a door fly. Just a door. Flying. Over the bus stop.
        Bits came down for ages after. Like burning snow.
        The pigeons haven't come back. They always come back.
        You're the one who did that, aren't you? You've got that look.
        I thought it was a gas main. Then I saw your face and I knew it wasn't.
        The heat hit me from across the road. Across the whole road.
        My hair smells of it. Burnt rubber. I just washed it this morning.
        Every dog in the neighbourhood is howling. Listen. Every one.
        The fire engine's going to be here for hours. Hours. Because of you.
        I've got glass in my shopping bag. From where, I don't even know.
        It's still burning. Look. It's still going. Doesn't it ever stop?
        My little boy thought it was fireworks. He clapped. I couldn't tell him.
        I've got the bang on my phone. I keep watching it. I don't know why.
        You know there were people in the café behind it? They all ran out the back.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I lived through the docks fire in the seventies. That was an accident. This was you.
        Knocked a picture off my wall. My late husband. Face down on the carpet.
      `),
    },
    {
      when: { job: ['construction', 'electrician', 'plumber'] },
      lines: L(`
        That's structural, that is. That wall's coming down by the weekend.
        I've done demolition. We plan that for weeks. You did it in a second.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Loud! Very loud! I give it nine out of ten. I've heard louder. Not by much.
        I was hoping for a bigger one, honestly. Kidding. Mostly. Sort of kidding.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        It lit the whole street up. Like daytime for a second. Orange daytime.
      `),
    },
  ],

  talkSawChase: [
    {
      lines: L(`
        You were the one with all the sirens. Don't pretend. I saw you.
        Eight police cars. I counted. I always count.
        You missed my bike by an inch. I measured. An inch.
        I've seen chases on TV. Never seen one go through the fruit market.
        They nearly had you at the lights. I thought that was it. Then you went up the pavement.
        Is it fun? Be honest. It looked a little bit fun.
      `),
    },
    {
      lines: L(`
        That was you in the {colour} {car}, wasn't it? Going {heading}?
        A {car}! I thought those were for grandparents and dog walkers.
        The {colour} {car} with the cops on it. Yeah. You. I'd know that driving anywhere.
      `),
    },
    {
      when: { job: ['cabbie', 'courier'] },
      lines: L(`
        You took the back of the market at fifty. I take that at fifteen and I still pray.
      `),
    },
  ],

  talkSavedByYou: [
    {
      lines: L(`
        You're the one who stopped that guy. I didn't get to say thank you. Thank you.
        I keep telling people about you. Nobody believes a stranger just stepped in.
        I bought you a coffee in my head. Every day since. That's a lot of coffee.
        That bag had my mum's ashes in it. Did you know that? You saved my mum. Again.
        I didn't think people did that any more. Help, I mean. Just help.
        I owe you. I don't have much. But I owe you.
        I was so shaken I forgot to ask your name. What's your name? Never mind. I'll call you hero.
        You made me feel safe on my own street again. That's not nothing.
        If anyone asks me about you, I've never seen you. You understand? Never.
        You didn't hesitate. I've thought about that a lot. You just went.
        My husband wants to shake your hand. He's not here. Shake mine twice.
        I've been walking that way home again, because of you. First time in months.
        The police asked me what you looked like. I said tall. You're not that tall. I said tall.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Young man, you're a credit to your mother. Tell her I said so.
        I've told the whole bingo club about you. You're famous at the bingo.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        I'd have had him if you hadn't. But. Yeah. Thanks. Seriously. Thanks.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        My hero! My saviour! My guy! I'm going to have a T-shirt made. With your face. Badly drawn.
        You and me, partner. Crime fighters. You do the fighting. I'll do the commentary.
      `),
    },
    {
      when: { minStars: 1 },
      lines: L(`
        You're in trouble now, aren't you? I can see it. If you need somewhere to stand still for a minute, stand here.
        Whatever they're after you for, I don't care. You helped me. Go. I'll tell them nothing.
      `),
    },
    {
      when: { district: 'westgate' },
      lines: L(`
        You're the chap who sorted that lad out. Proper job. Let me buy you a pint some time.
      `),
    },
    {
      when: { job: 'parent' },
      lines: L(`
        My daughter saw what you did. She keeps acting it out. You're the good guy in the game now.
      `),
    },
  ],

  talkPaidByYou: [
    {
      lines: L(`
        Back again? You know where everything is by now.
        Thanks for earlier. Cash, too. Nobody pays cash any more.
        You're my best customer today. Don't tell the others.
        Everything working okay with what you bought? No returns, mind.
        Good to see you. Most people only come in once.
        I put your change in the tip jar for you. Joking. It's in my pocket. Joking.
        You want a bag for that? Bags are extra now. Everything's extra now.
        I like a customer who knows what he wants. In, out, polite.
        I gave you the good one, by the way. From the back. You didn't hear that.
        Come by Friday, we're getting a new delivery. You'll like it.
        Have a good one. Seriously. Look after yourself out there.
        I remember everyone who says thank you. You said thank you.
      `),
    },
    {
      when: { shop: 'gunstore' },
      lines: L(`
        Treating it right? Cleaned it? You'd be amazed how many don't clean them.
        Same again? Ammo's a bit dearer this week. Supply thing.
        That's a fine piece you picked. Don't do anything I'd read about in the paper.
      `),
    },
    {
      when: { shop: 'store' },
      lines: L(`
        Back for more of the crisps? We've got the new flavour. It's terrible. People love it.
        The coffee machine's working again, by the way. For now.
      `),
    },
    {
      when: { shop: 'diner' },
      lines: L(`
        You again! The usual? You don't have a usual yet. I'll give you one.
        Pie's fresh. Well. Fresh this morning. Fresh-ish.
      `),
    },
    {
      when: { shop: 'boutique' },
      lines: L(`
        That jacket's working for you. I said it would. I'm always right about jackets.
        Come back in a week, we're getting new stock in. You'll want first pick.
      `),
    },
    {
      when: { shop: ['pawn', 'fishmarket', 'tackle'] },
      lines: L(`
        Anything else for me today? I'm buying, I'm selling, I'm listening.
        You've got an eye for it. Most people walk past the good stuff.
      `),
    },
  ],

  talkOnTheNews: [
    {
      lines: L(`
        You look exactly like a man they showed on the news. Exactly. Do you have a twin?
        My mum saw your face on TV and phoned me. Not to warn me. To ask if you were single.
        I've seen you. I don't know where. The news? The post office? Probably the post office.
        Are you that guy? From the thing? The chase thing? No? Okay. You look like him.
        You're famous round here. Not good famous. Famous.
        I won't say anything. I don't watch the news. I just saw it. On the news.
        They used a really bad photo of you. You look better in person. Sorry. Is that weird?
        Somebody at work did an impression of you. From the news. It wasn't good.
        I thought you'd be taller. From the helicopter footage.
        They called you a menace on the radio. A menace! Like in a cartoon.
        Can I get a selfie? For my brother. He won't believe me.
        Nice to meet you. I won't ask. I really, really want to ask.
        I'm not going to call anyone. You've got kind eyes. For a fugitive.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You were on the six o'clock news. I don't approve. But you looked very smart.
        My husband says you're a hooligan. I say you have a lovely jaw.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro, you're literally trending. My whole group chat is you. Can I touch your jacket?
        There's a song about you now. It's not a good song.
      `),
    },
    {
      when: { job: 'journalist' },
      lines: L(`
        Can I get a quote? Anything. "No comment" works. I'll take "no comment".
        I wrote the piece about you. Page four. I got your height wrong. Sorry about that.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Famous! You and me both! I was in the paper once. Biggest marrow in the county. Still counts.
      `),
    },
  ],

  provokeWitness: [
    {
      lines: L(`
        I saw what you did. You want to add me to the list? Go on.
        Don't puff your chest at me. I watched you run off like a rabbit.
        I'm not scared of you. I'm scared of what you're carrying. Different thing.
        Keep walking. I've already told them. Nothing you say changes it.
        You want an argument? I'll give you one. Right after the police get here.
        I don't owe you silence. Nobody owes you anything.
        I've seen you at work. Not impressed. Back off.
        I'm going to cross the road now. Not because of you. Because of the smell.
        Oh, now you want to talk? Funny. You weren't talking back there.
        I've got your face memorised. Go on. Give me something else to remember.
        You're a coward with a fast car. That's what you are.
        Say whatever you want. You still did it. I still saw it.
      `),
    },
    {
      lines: L(`
        Enjoying the {colour} {car}? It's not yours. I hope it stalls at every light.
        I watched you take that {car}. I'll watch you lose it too.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Say that again. Go on. I dare you. I've had a long day.
        You touch me and I'll make sure you regret it. I saw what you did. I'm ready.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh, sod off, you little thug. I've seen bigger and uglier and they all ended up in jail.
        I'm eighty. What are you going to do? Shorten my retirement?
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Ha! I saw you! I see everything! I'm basically a satellite with a hat!
        Bring it! I've been training! Not in anything specific! Just in general!
      `),
    },
  ],
};
