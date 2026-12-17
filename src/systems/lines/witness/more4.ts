/**
 * Top-ups so every witness situation has at least forty lines (tests/witnessLines.test.ts), with the
 * local colour (Westgate, the harbour, Palm Crest), the old, the young and the local characters.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const MORE_FILL: Bank = {
  witnessCallCar: [
    {
      lines: L(`
        Police? I'm watching a {colour} {car} go round the block for the third time. Plate {plate}.
        It's parked on the double yellows outside the school. {colour} {car}. Engine running. I don't like it.
        He took the {colour} {car} off the forecourt. Right off the forecourt. Heading {heading}.
        Can you trace a plate? {plate}. It's a {car}. {colour}. He just did something awful.
        It's a {car} with one headlight now. {colour}. Should be easy. Going {heading} on {street}.
        I'm in the car behind him. {colour} {car}. I'm not following him. I'm just going the same way.
        No, I'm not hurt. My wing mirror is. A {colour} {car} took it off. Plate {plate}.
        Write this down. {colour}. {car}. {plate}. {heading}. Did you get all that? Good.
        I'm hiding behind the post box. He's in a {car}. {colour}. He's looking for someone.
        It's the {car} from the news earlier. {colour} one. It's here now. On {street}.
        He just did a U-turn across four lanes. {colour} {car}. Now going {heading}.
        Officer, the {colour} {car}'s back window is smashed. That's how you'll know it.
        It went into the car park and out the other side. {colour} {car}. Heading {heading}.
        My son says it's a {car}. He knows these things. {colour}. Plate starts {plate}.
        It nearly hit the ice cream van. A {colour} {car}. The ice cream van, for God's sake.
        There's a {colour} {car} parked on the pavement with the doors open. Nobody in it.
        I'm reading it off now. {plate}. {colour} {car}. He's pulling away. He's going.
        It's definitely a {car}. I sell them. {colour}, this year's paint. Gone {heading}.
        Hello? Hello? The line's bad. {colour} {car}. {heading}. {plate}. Did you hear me?
        A {colour} {car} just came off the bridge flying. Literally flying. Heading {heading}.
        He's stopped at the lights like nothing happened. {colour} {car}. On {street}. Hurry.
        That {colour} {car} has been sitting outside the bank for ten minutes. Plate {plate}.
      `),
    },
    {
      lines: L(`
        It's a car. I don't know cars. It was fast and it was loud and it went that way.
        A car. Big-ish. Darkish. Look, it went past very quickly, all right?
      `),
    },
  ],

  copRadioChase: [
    {
      lines: L(`
        Suspect vehicle {colour} {car} has gone dark. Lights off. Heading {heading} on {street}.
        Be advised, the {car} is leaking fluid. He's leaving a trail. Follow the trail.
        Air one has a visual. {colour} {car}. Turning {heading}. Ground units close up.
      `),
    },
  ],
  talkSawCopKilled: [
    {
      lines: L(`
        I've got the officer's hat. It rolled to my feet. I don't know who to give it to.
        Do you know how many forms there'll be? For a dead cop? Every one of us is going to be asked.
        The siren on that car's been going since. Nobody knows how to turn it off.
      `),
    },
  ],

  talkSawRunOver: [
    {
      lines: L(`
        You know he was a postman? Bag everywhere. Letters all over the road. People's letters.
        I picked up his glasses. They're in my pocket. I don't know why I'm keeping them.
        You drove off so fast the car next to me rocked.
      `),
    },
  ],

  talkSavedByYou: [
    {
      lines: L(`
        I've been looking out for you. I wanted to give you something. I've only got a banana. Want the banana?
        My son says you should get a medal. I told him they don't give medals for that. They should.
        When that guy grabbed me I thought that was it. Then there you were.
      `),
    },
  ],

  talkPaidByYou: [
    {
      lines: L(`
        Pleasure doing business. Don't spend it all in one place. Oh, you already did. Here.
        I'll remember your face. In the good way. The customer way.
        Thanks for not haggling. Everyone haggles. It's exhausting.
        You're welcome back any time. Any time we're open. Which is always.
      `),
    },
  ],

  provokeWitness: [
    {
      when: { district: 'westgate' },
      lines: L(`
        Go on, have a go. I watched you nick that car. You don't frighten me, sunshine.
        Don't you come the big man with me. I saw everything, I did.
        Oh, jog on. Everybody on this street knows what you are.
      `),
    },
  ],

  copDropWeapon: [
    {
      lines: L(`
        Hey! Gun on the ground! Do it now!
        Weapon down! Down! Do not raise it!
        Drop the weapon! Hands on your head!
        You will drop that gun or you will be shot! Drop it!
        Let it go! Open your hand and let it go!
        Gun down! Step back from it! Keep your hands up!
      `),
    },
  ],

  talkSawShots: [
    {
      lines: L(`
        I counted three. Bang, bang, bang. Then you just stood there like you'd rung a doorbell.
        You know the café closed early because of you? They put the sign up and everything.
        My mum heard it from her flat. She rang me to ask if it was the bins. It wasn't the bins.
        Next time you want to fire that thing, go to the range. They have walls for that.
        A woman dropped her shopping and just left it. Oranges rolling down the street.
        Nobody got hit. I keep saying it to myself. Nobody got hit.
        You took a big chunk out of the post box. The post box! It's had a hard enough life.
        I'm pretending I didn't see. It's easier for me. And for you, I'd think.
        Was that meant to scare people? It did. Well done. Truly. Awful.
        I thought someone had been shot. I was waiting to hear the screaming. It never came.
      `),
    },
    {
      when: { district: ['harbor', 'strip'] },
      lines: L(`
        Round here people fire off a few now and then. Not usually at lunchtime. Read the room.
      `),
    },
  ],

  shoutSawMugging: [
    {
      lines: L(`
        Hey! Give her the bag back! Give it back!
        He's robbing that kid! Right there! Somebody!
        He took everything off him! His watch, his wallet, everything!
        He's going through her pockets! Get off her!
        Somebody stop him! He's mugged that man and he's walking off!
        He's pointing a gun at someone for their phone! Help!
      `),
    },
  ],

  shoutSawAtm: [
    {
      lines: L(`
        That man's being robbed at the cash machine! Call someone!
        He's making her take out more! She's crying! Stop it!
        Don't go near the machine! He's got someone at gunpoint!
        He's robbed the guy at the cash point! He's walking away!
        Hit the alarm! He's robbing the customers!
        He's got the man's card and his cash! Somebody help him!
        Oh God, he's got her up against the machine!
        Stop! That's someone's savings! At the machine!
        He took the man's money right as it came out! Right out of the slot!
      `),
    },
  ],

  talkSawMugging: [
    {
      lines: L(`
        That man you robbed works nights at the hospital. He was on his way in. Did you know that?
        You saw her coming from the cash machine and you followed her. I watched you follow her.
        He didn't even fight. He just looked so tired. Like it'd happened before.
        I gave the lady I saw you rob my bus fare. She needed to get home somehow.
        I'll tell you what I told the police. Everything. Every little thing.
        I'm walking with my keys between my fingers now. Thanks to you.
        It was the cash machine one, wasn't it? You waited until she put her PIN in.
        You looked right at me after. I thought I was next.
        What do you do with it all? Honestly. What does it buy you?
        She called her daughter afterwards. On someone else's phone. Because you had hers.
        You went for the old man because he was slow. Everyone saw that.
      `),
    },
  ],

  shoutSawPickpocket: [
    {
      lines: L(`
        He's had your wallet, mate! Check your back pocket!
        Watch it, everyone! There's a thief in the queue!
        Hey! I saw your hand in her bag! Put it back!
        Somebody grab him! He's just lifted a phone!
        That's not yours! I saw you take it! I saw you!
        Pickpocket! By the bus stop! He's got somebody's purse!
        Ma'am! Your bag! He's been in your bag!
        Oi! Fingers! Keep your fingers to yourself!
        Somebody stop him! He just dipped that lady!
      `),
    },
  ],

  talkSawPickpocket: [
    {
      lines: L(`
        I saw you lift that wallet. I'm not going to say anything. But I want you to know I saw.
        That was my friend you robbed. She's been crying in the shop. Over a wallet. Over her mum's wallet.
        You did it while he was asking you the time. While he was being nice to you.
        You've got very soft hands. Not in a good way. In a suspicious way.
        She thought she'd dropped it. She went back and searched the whole pavement.
        I've moved my phone to my front pocket. I'm holding it. Look. I'm holding it.
        I'd like a little more distance between us. Maybe a street.
        You lifted his phone and he was mid-sentence. He kept talking. To nobody.
        Does it make you feel clever? It looks like it makes you feel clever.
        I'm going to warn people. Round here. That's what I'm going to do.
        You got his wallet and his train ticket. He's stuck here now. Did you think of that?
        I don't carry anything. You'd get a receipt and some fluff. Go ahead.
        Everyone at the bus stop is holding their bags now. Look at them. Because of you.
        The guy you robbed came back looking for you. Big guy. Very big. Just so you know.
      `),
    },
  ],

  shoutHiding: [
    {
      lines: L(`
        Hey, there's someone crouched behind the parked cars! Is that the guy?
        Are you okay down there? Oh. Oh, you're him. Right. I'll just... go.
        I can see your feet under the van! Everyone can see your feet!
        Mum, come and look, there's a man in the bin cupboard!
      `),
    },
  ],

  talkSawHiding: [
    {
      lines: L(`
        You know you've been crouching there twenty minutes? Your legs must be dead.
        I'm not judging. Everyone needs a hiding place sometimes. Mine's the bath.
        They asked me if I'd seen anyone. I said a fox. You're the fox.
        Look, I've got a back door. I'm not offering. I'm just saying I've got one.
        If they come back I'm saying you threatened me. Just so we're clear.
        You smell like the bins now. Just a heads up. They'll smell you coming.
        Don't come out the front. They've parked one on the corner. Two cops eating chips.
        Are you hungry? You look hungry. No. I'm not feeding a fugitive. Have a crisp.
        That's my bike you're hiding behind. Please don't take my bike.
        I won't say anything. I've decided. Don't ask me why. I don't know why.
      `),
    },
  ],

  shoutCrashStolen: [
    {
      lines: L(`
        He didn't even get it out of the street! Ha! Look at him!
        That's the one he just took! Into the post! The very first post!
        All that and he crashed it twenty metres away!
        Somebody tell the owner the car's back! Mostly!
        Oh, he's crashed the stolen car! Brilliant! Somebody call it in!
      `),
    },
  ],

  copLostCover: [
    {
      lines: L(`
        Sorry, officer. I've just come out of the shop. Haven't seen a soul.
        Nope. Nobody. Lovely and quiet. Is something wrong, officer?
        He went towards the beach, I think. Long way. Very long way. That way.
        A man? Running? No, officer. Just joggers. We get loads of joggers.
        I wasn't looking, officer. I was reading. Very good book. Didn't look up once.
        I'd love to help, officer. I really would. But I've seen nothing all day.
        He went the other way, officer. I'm sure of it. Absolutely the other way.
        I think he got in a taxi. Yes. A yellow one. Going to the airport. Probably.
        Can't say I've seen anyone, officer. Have you tried the next street over? Or the one after that?
        No, officer. And I've been standing here a while. My feet are killing me. Nobody came by.
      `),
    },
  ],

  shoutSmashedCar: [
    {
      lines: L(`
        Hey! Somebody stop him! He's smashing up a parked car!
        That's Mr. Kowalski's car! He's had it since the nineties!
        He smashed the window and walked off! Just walked off!
        The alarm! Somebody turn off the alarm! Somebody stop him!
        What is wrong with you? You just smashed a stranger's car!
      `),
    },
  ],

  talkSawSmash: [
    {
      lines: L(`
        You did that car in about ten seconds. Every window. What did it ever do to you?
        The owner's a delivery driver. That's his job. You smashed his job.
        The glass is going to be in the gutter for weeks. Kids walk here.
        I've seen tantrums. That was a tantrum. A big, expensive tantrum.
        Did you even take anything? Or was it just for fun?
        You know what that car alarm was playing? A little tune. It's still going.
        I hope your hand hurts. It looked like it hurt. Good.
        The owner came out and just sat on the kerb. Holding a wing mirror.
        Somebody's going to find their sat nav gone and think the whole street's rotten. Thanks.
        I took a picture. Of you, and the car. Both. Insurance, you see.
        There's a tow truck coming. For a car that was fine an hour ago.
        You whistled. While you did it. You whistled.
        I'd have bet money that car would outlive me. It was built like a fridge.
        Was it the bumper sticker? It was a bit smug. Still.
        It'll be in the local paper. "Vandal strikes again". You'll be famous. Sort of.
      `),
    },
  ],

  shoutBurningCar: [
    {
      lines: L(`
        Fire! The car's on fire! Somebody call the fire engine!
        It's going up! Get away from it! Now!
        The smoke! Don't breathe it in! It's poison!
        Somebody move that bike! It's right next to the fire!
        Get everyone back from the burning car! Everyone!
        Oh no, it's spreading to the bin! The bin's on fire too!
      `),
    },
  ],

  copRecogniseYou: [
    {
      lines: L(`
        I know you. Don't think I don't. You're the one who made me late for my own birthday.
        Stop right there. No, I'm joking. Walk on. But I know you.
        I'd recognise those shoulders anywhere. You hunch when you drive. Same as now.
        Hello again. Last time I saw you, you were going backwards up a one-way street.
      `),
    },
  ],
};
