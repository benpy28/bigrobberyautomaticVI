/**
 * The people left alive where you killed: what they say when you talk to them (T), provoke them (G),
 * and what they shout on their own (crying for help once you've gone, and at you when they see you
 * again). Graded by how bad it was (survivorMany: three or more dead; survivorFew: one or two;
 * survivorHurt: people shot, nobody dead) and by who they are (clerk, temper, age, job, wildcard).
 * Tokens: {victim} (a first name of someone you killed there), {count}, {place}, {weapon}.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const SURVIVORS: Bank = {
  survivorMany: [
    {
      lines: L(`
        Please. Please. I didn't see your face. I didn't see anything.
        You killed everyone. Everyone. Why am I still here?
        I can't stop shaking. Look at my hands. I can't make them stop.
        They're all on the floor. They're all just on the floor.
        Don't. I've got kids. Two of them. Please, I've got kids.
        I'll be quiet. I'll lie down. Just tell me what to do and I'll do it.
        I keep waiting to wake up.
        You don't have to do this. Nobody's coming. Just go. Please just go.
        There was so much noise and then there wasn't any.
        I hid behind the shelf. I heard every shot. I counted them.
        Why? What did any of them do to you?
        I'm not going to scream. See? I'm not screaming.
        My ears are ringing. I can barely hear you. Don't hurt me.
        I can't feel my legs. I think I'm sitting down. Am I sitting down?
        Whatever you want, take it. Take my phone, my car, anything.
        I won't call anyone. I swear on my mother. I swear.
        You looked right at me. Why did you look at me like that?
      `),
    },
    {
      tier: 'good',
      lines: L(`
        {count} people. You killed {count} people in {place} and you want to talk to me?
        {victim} was just buying milk. That's all. Milk.
        You killed {victim}. I've known {victim} eleven years.
        {victim} had a birthday on Friday. We were doing a cake.
        Don't make me the next one. {count} is enough. {count} is so much more than enough.
        I watched {victim} fall. I'll watch it every night now. Is that what you wanted?
        You shot {victim} like it was nothing. Like swatting a fly.
        {place}. I come to {place} every single day. I'm never coming back.
        Please. I'm not {victim}. I'm nobody. Leave me be.
        The police will count them. {count}. They'll want to know why. So do I.
      `),
    },
    {
      when: { role: 'clerk' },
      tier: 'good',
      lines: L(`
        The till's open. It's open, take it, take all of it, I won't touch the button.
        My hand's off the alarm. See? Off. Both hands where you can see them.
        I've worked this counter nine years. Nine years. Nobody ever did this.
        {victim} was my regular. Same coffee every morning. Every morning.
        There's a safe in the back. I don't know the code. I swear I don't know the code.
        Take the cigarettes, take the lottery money, take whatever. Just let me close.
        I already pressed it. I'm sorry. I already pressed it before you looked at me.
        You killed my customers. My customers. They just came in for bread.
        I'll wipe the camera. I know how. I'll wipe it, just let me live.
        I'm on the floor. I'm staying on the floor. I'm not getting up.
        Who's going to clean this? Who's going to tell their families? Me?
        {count} people in my shop. {count}. I'm going to sell it. I'm going to sell this place.
        Please, my manager's not even here. I just do the evenings.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Go on then. Finish it. I'm not begging a coward.
        You think a gun makes you something? You're nothing. You're less than nothing.
        I'll remember your face. Every line of it. I'll stand up in court and point.
        {victim} was worth ten of you. A hundred.
        Look at me. Look at me! You don't get to look away after that.
        I hope they find you. I hope you hear sirens every night of your life.
        You killed {count} people for what? For what?!
        I'm not running. My legs won't work anyway. So you can listen to me.
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        It's very quiet now. Isn't it quiet.
        I think I'll just sit here a while. If that's all right with you.
        I keep folding this receipt. I don't know why. I keep folding it.
        There's blood on my shoe. Someone else's. I liked these shoes.
        I'm fine. I'm fine. I'm totally fine. Why is everyone so still?
        I was in line. I was just in line, behind {victim}.
        Somebody should turn the music off. It's still playing. Why is it still playing?
        I need to call my sister. What's my sister's number? I've had it for twenty years.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I've lived seventy years in this city. I never thought I'd see this. Not here.
        I'm too old to run, son. Do what you're going to do.
        I buried my husband last spring. I thought that was the worst day. I was wrong.
        My heart. My heart's going too fast. I have pills. In my bag. Please.
        You were someone's baby once. Somebody held you. What happened to you?
        I'll pray for them. And God help me, I'll pray for you too.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro. Bro, please. I'm nineteen. I haven't done anything yet.
        I filmed nothing. Look, my phone's dead. It's dead. Look at it.
        This isn't real. This is not real. Somebody tell me this isn't real.
        I just came in for an energy drink. That's it. That was the whole plan.
        My mum's going to see this on the news and think I'm one of them.
        I can't breathe. I can't breathe properly. Is this a panic attack?
      `),
    },
    {
      when: { job: 'parent' },
      lines: L(`
        My daughter's in the car outside. She's four. Please. She's four years old.
        I have to pick up my son at three. Please let me pick up my son.
        Their kids are going to wait at the school gate and nobody's going to come.
        I promised mine I'd be home for bath time. I promised.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        Let me check them. Please. Some of them might still have a pulse. Let me check.
        I'm a nurse. I can help them. Just let me move. I won't go near you.
        Pressure. Somebody needs pressure on that wound. Let me do my job.
        I've seen gunshot wounds before. Never in a place I buy my lunch.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        I counted {count}. Did you count {count}? I've been counting things all my life.
        Okay. Okay okay okay. You and me. We're the only two left awake. That's weird, right?
        I've had a lot of bad days, pal. This one goes in a frame.
        I'm going to tell everyone you looked tired. That's my revenge. You looked tired.
        The universe owes me one now. Big time. You're my witness. Ha. Witness.
      `),
    },
  ],

  survivorFew: [
    {
      lines: L(`
        You shot him. You just shot him. He was standing right next to me.
        I didn't see anything. I wasn't even looking. I was looking at my phone.
        Please. I'm not going to say anything. I don't even know who you are.
        Why would you do that? He didn't do anything to you.
        I need to sit down. I really need to sit down.
        My heart's going so fast I can hear it.
        Are you going to shoot me too? Just tell me. I want to know.
        I've never seen anybody die. That's the first time. That's the first time I ever saw it.
        I'm going to go now. Okay? I'm going to walk out very slowly.
        There's blood on the floor. There's so much of it. How is there so much?
        She was laughing a minute ago. She was laughing at something on the radio.
        Don't look at me. Please don't look at me like that.
        What is wrong with you? What is actually wrong with you?
        Someone needs to call an ambulance. Not me. I won't. Someone.
        I won't tell them anything. Not your face. Not your clothes. Nothing.
        It happened so fast. One second they were there.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        {victim}. {his} name was {victim}. You don't even know that, do you?
        You killed {victim}. {victim} used to hold the door for everybody.
        {victim} was going to quit next week. Next week. {he} told me this morning.
        I was talking to {victim}. Mid-sentence. You shot {him} mid-sentence.
        {victim} owed me twenty bucks. That's what I was thinking when {he} fell. Twenty bucks.
        Was it the {weapon}? Is that what you do with the {weapon}? Walk in and do that?
        I come to {place} every Tuesday. {victim} comes every Tuesday. Came. Came.
        {victim}'s got a dog. Who's going to feed the dog?
      `),
    },
    {
      when: { role: 'clerk' },
      tier: 'good',
      lines: L(`
        Don't. Don't. The money's in the drawer. I'll open it. I'm opening it.
        That was my customer. I sold him gum two minutes ago.
        You killed {victim}. In my shop. In front of the lottery stand.
        I'm keeping my hands up. My hands are up. The alarm's under the counter, I'm not touching it.
        I've got the code for the back. You want the back? I'll give you the back.
        I'm going to be sick. Can I be sick? I'm going to be sick behind the counter.
        Who's going to tell his wife? She comes in on Sundays.
        I'll say it was someone else. Tall guy. Mask. I'll say that.
        My boss told me never to be a hero. I'm not being a hero. Look how not a hero I am.
        It's on camera. I'm sorry. It's all on camera. It goes straight to the office.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You coward. You shot a man who had his back to you.
        I'll be there when they put you away. Front row.
        Go ahead. Do me too. I'd rather that than look at you.
        You think I'm scared? I'm too angry to be scared.
        I saw you. Every detail. I'm going to describe you down to your shoelaces.
        {victim} would have laughed at you. Little man with a {weapon}.
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        I think I'm in shock. I read about this. This is what shock feels like.
        I should be screaming. Why am I not screaming?
        My coffee's still warm. Look. It's still warm.
        I'm going to keep very still now. That seems like the best idea.
        He fell so slowly. Like he was sitting down.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I've seen men die in hospitals. Not like that. Never like that.
        You've no shame. None at all. Your mother would weep.
        Leave an old woman be. I've nothing you want.
        In my day a man settled things with his fists. And regretted it after.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Dude. Dude. You just killed a guy. You just killed a guy in front of me.
        I'm literally shaking. I'm going to throw up. Don't shoot me.
        I swear I'll delete everything. I didn't post anything. I swear.
        This was supposed to be a normal day. I had a quiz later.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Okay. New rule. Nobody else gets shot today. You and me, we agree on that, yeah?
        I saw that. I saw ALL of that. My eyes are cameras, pal. Organic cameras.
        You know what you need? A hobby. Pottery. Birdwatching. Anything.
        I'm going to stand here and judge you. That's all I've got. Heavy judgement.
      `),
    },
  ],

  survivorHurt: [
    {
      lines: L(`
        You shot at us. You actually shot at us. We were just standing here.
        He's bleeding. He's bleeding, you idiot, and you want to chat?
        Get away from us. Get away. We're calling for help as soon as you leave.
        Somebody was screaming. I think it was me. I think I was the one screaming.
        There are holes in the wall. Bullet holes. Right where my head was.
        Why? Just tell me why.
        I've never been this scared in my life. Never.
        Please. They need a doctor. Let me go get someone.
        I ducked. I just ducked. If I hadn't ducked...
        Nobody's dead. Nobody's dead yet. Don't change that. Please don't change that.
        You missed me by this much. Do you know that? This much.
        There's glass everywhere. In my hair. I can feel it in my hair.
        Stop. Whatever this is, just stop now.
        I'll put pressure on it. I'll take care of him. You just go.
        Is it over? Are you done?
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        You shot up my shop. The glass on that fridge cost more than I make in a month.
        There's a hole in my counter. In my counter. I was standing behind my counter.
        Take what you want and get out before someone dies in here.
        Customers. You shot at my customers. Who does that?
        I've got my hands flat on the counter. Flat. Nowhere near the button.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You nearly killed me, you lunatic! Look at this! Look at my arm!
        If my hands weren't shaking I'd knock you flat.
        Spray and pray, huh? Couldn't even hit what you aimed at.
        Every one of those bullets is going in your file. Every single one.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        You missed! Ha! You missed me! I'm basically bulletproof. Write that down.
        Okay that's a new scar story. Thanks, I guess. Terrible delivery though.
      `),
    },
  ],

  provokeSurvivor: [
    {
      lines: L(`
        Don't. Please don't. I already watched you do it once.
        Why are you talking to me? Why aren't you running? Everyone's coming for you.
        You want me to say something? Fine. You're a monster. There. Now leave me alone.
        I'm not going to fight you. I saw what you did. I'm not stupid.
        Leave me alone! Leave me ALONE!
        Laugh it up. I'll be the one laughing at your trial.
        You think insulting me makes it worse? It can't get worse. You made sure of that.
        I'm shaking. Are you happy? Is this what you wanted, to see me shake?
        Just walk away. Walk away and let me cry in peace.
        I don't care what you call me. I'm alive. That's all I care about.
        Please. I'm begging you. Don't start on me. I'll do whatever you say.
        You're going to do it anyway, aren't you? So stop talking.
        I can still hear the shots. Can you hear them? I can still hear them.
        You killed people and now you want an argument? You're sick.
        Get away from me. Somebody help! He's talking to me!
      `),
    },
    {
      when: { temper: 'hot' },
      tier: 'good',
      lines: L(`
        Call me that again. Go on. You killed {victim} and you want to trade insults?
        I'm not scared of you anymore. You took all of it already.
        Say one more word and I swear I'll go for that {weapon} with my bare hands.
        You're a coward with a gun. Take it away and you're a coward with nothing.
        {victim}'s blood is still on your shoes and you're mouthing off at me?
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        I'm not going to answer that. I'm going to sit here and wait for the police.
        Words. You're throwing words at me. After that. Words.
        I'm sorry. I don't know what I did. I'm sorry. I'm sorry.
        I can't think. I can't think of anything to say back.
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        You want to insult me too? After you've done that in my shop? Just take the money.
        I've got nothing left to give you. Not even a comeback.
        Get out of my store. Please. I'm begging you. Get out of my store.
      `),
    },
  ],

  survivorCryOut: [
    {
      lines: L(`
        Help! Somebody! He's not breathing!
        Call an ambulance! Somebody call an ambulance!
        Is anyone out there? We need help in here! Please!
        Stay with me. Stay with me. Help's coming. Somebody please be coming.
        He's gone. He's gone! The one who did it, he's gone! Help us!
        Somebody get a doctor! There's people hurt in here!
        Don't move him. Don't move him. Just press on it.
        Please! Anybody! Is anybody out there?
        Oh God. Oh God, oh God. Wake up. Please wake up.
        Lock the door! Lock the door in case he comes back!
        Is it safe? Is he really gone?
        Someone needs to call nine-one-one. My phone's in pieces!
        Hold on. Hold on, the sirens are coming. I can hear them. Hold on.
        Can somebody help me? I can't lift him on my own.
        Get a towel! Anything! He's bleeding through everything!
      `),
    },
    {
      tier: 'good',
      lines: L(`
        {victim}! {victim}, can you hear me? Squeeze my hand!
        Somebody help {victim}! Please! {he} needs a doctor!
        {victim}'s not moving. {victim}! Come on, come on!
        He killed {victim}! He just walked out! Somebody stop him!
        {count} of them! There's {count} of them on the floor! We need ambulances!
        Somebody call {victim}'s family. Somebody has to call {his} family.
        I've got {victim}. I've got you. I'm right here. Don't you dare go.
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        I pressed the alarm! I pressed it! Where are you people?
        Everyone stay down! Stay down until the police get here!
        Don't touch anything! The police will need it like it is!
        Call it in! Robbery and a shooting at {place}! Somebody call it in!
      `),
    },
  ],

  shoutYouKilled: [
    {
      lines: L(`
        That's him! That's the one! He's the one who killed them!
        You! You came back! Why would you come back?
        Murderer! There's a murderer right there!
        It's him! Somebody! It's the man who did it!
        Stay away from me! I saw what you did! I saw everything!
        Don't you dare come near me! Not after that!
        He's back! Everybody, he's back!
        I'd know you anywhere. I'll know you till the day I die.
        You've got blood on you. You've still got their blood on you!
        Police! Police! He's right here!
        How can you just walk around? How can you just walk around like that?
        You should be in a cell! You should be in a hole!
        Look at him, strolling about. Like nothing happened. Like nobody died.
        Get away from here! Haven't you done enough?
        That's the face. I've seen that face every time I close my eyes.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        You killed {victim}! I watched you do it!
        That's the man who shot {victim}! Somebody grab him!
        You! From {place}! You killed {count} people in {place}!
        {victim} had a family, you animal!
        Remember me? I was there when you killed {victim}! I was right there!
        That's him, from {place}! The {shirt}! I know that {shirt} anywhere!
        It's the one with the {weapon}! From {place}! Run!
        Murderer! You murdered {victim}! Everyone look at him!
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Get out! Get out of my shop! You killed people here!
        Not again. Please, not again. There's nothing left to take.
        I've got your picture on the camera, you hear me? Your picture!
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Come here! Come here and try that again with me looking!
        I hope you rot! You hear me? You killed {victim} and I hope you rot!
        Coward! Walking around like a free man!
      `),
    },
  ],
};
