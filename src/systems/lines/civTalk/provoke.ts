/**
 * Insults and their answers, and people who are done talking.
 * youProvoke1/2/3 are said by the PLAYER (a man about 30); a `when` on those sets
 * describes the person being provoked. Everything else is said by the civilian.
 */
import type { LineSet } from '../types';
import { S } from './util';

export const PATIENCE_OUT: LineSet[] = [
  S(undefined, `
    Okay, I've got to go.
    Nice chatting. Bye now.
    I'm late for something. Anything.
    Alright, this is getting weird.
    I'm going to go stand somewhere else.
    Right, I'd better get on.
    Anyway. I should go.
    Okay, well, take care.
    I've really got to get going.
    Sorry, I need to be somewhere.
    Good talking to you. See you around.
    Okay. That's enough chat for me today.
    I'll leave you to it.
    Right. Bye, then.
    Sorry, my bus is coming.
    Got to run. Literally.
    I think that's me done. Have a good one.
    Okay, I'm off. Mind how you go.
    I've got things to do. You know how it is.
    Lovely. Okay. Going now.
    Sorry, I'm going to be late.
    Let's leave it there, yeah?
    I need to get back to work.
    That's my phone. Sorry. Bye.
  `),
  S({ age: 'old' }, `
    Well, I'd best be off. My legs don't like standing still.
    That's enough for me, dear. I need a sit down.
    I've got a programme on at four. Goodbye now.
    My daughter's expecting me. Off I go.
  `),
  S({ age: 'young' }, `
    Okay, I'm gonna head off.
    Cool, cool. Anyway, see you.
    Right, I've got to go. My mates are waiting.
    Yeah, I'm off. Later.
  `),
  S({ warmth: 'warm' }, `
    It's been lovely, really. I just have to go.
    I'd stay and chat all day if I could. Take care of yourself.
    Nice to meet you. Hope the rest of your day's good.
  `),
];

export const BRUSH_OFF: LineSet[] = [
  S(undefined, `
    Not interested.
    Sorry, busy.
    No thanks.
    I'm not stopping.
    Can't talk, sorry.
    Not now.
    I'm on the phone. Well, I'm about to be.
    No, sorry.
    I'm good, thanks.
    Sorry, I'm meeting someone.
    Not right now, thanks.
    Leave it, mate.
    I'm in a hurry.
    Ask someone else.
    I don't do chatting.
    Please don't.
    Nope.
    Not today, thanks.
    I'm just trying to get home.
    I've got nothing to say to you.
    Keep walking.
    Mm. No.
    Sorry, I don't talk to strangers.
    I've had a long day. Not now.
  `),
  S({ age: 'old' }, `
    I don't buy anything at the door, young man. Or on the street.
    Not today, thank you.
    I'm not deaf, I'm just not interested.
  `),
  S({ age: 'young' }, `
    Uh, no.
    Why are you talking to me?
    I've got my headphones in for a reason.
  `),
  S({ sex: 'f' }, `
    I'm not looking to chat, sorry.
    I'm meeting someone. Bye.
    No, thanks. I'm fine.
  `),
  S({ time: 'night' }, `
    It's late. I'm not stopping for anyone.
    Not at this hour, sorry.
  `),
];

export const BACK_OFF: LineSet[] = [
  S(undefined, `
    Sorry, sorry. My mistake.
    I don't want any trouble.
    Okay. I'm going. Have a good one.
    Whatever you say. Bye.
    Nope. Not today.
    Leave me alone, please.
    Alright, alright. I'm going.
    Fine. Forget it.
    I didn't mean anything by it.
    Okay. You win. Bye.
    Look, I'm just walking.
    Sorry I looked at you. I'm going.
    No problem. I'm off.
    Let's just leave it.
    I'm not getting into this.
    Okay, okay. Calm down.
    Sorry. Have a nice day.
    Not worth it. I'm going.
    Right. I'm leaving now.
    Fine. Whatever.
    You're right, I'm wrong. Bye.
    Okay. I'm not looking for a fight.
    Sorry if I upset you.
    Just let me go, please.
    I'm going to go now, okay?
    It's fine. It's all fine.
    Sure. Sorry. Goodbye.
    Don't. I'm going.
    I'm not doing this.
    Okay, mate. You have a good day.
    I'm just going to go.
    Sorry. I'll get out of your way.
    Fine. You win.
    Okay. Bye.
    Nah. I'm not doing this today.
  `),
  S({ age: 'old' }, `
    I'm too old for this. Good day.
    There's no need for that. I'm going.
    Young man, I'm not going to argue with you.
    My heart can't take this. Leave me be.
    You should be ashamed. I'm going home.
    I'll go. There's no need to be nasty.
  `),
  S({ age: 'young' }, `
    Okay, bro, chill. I'm going.
    Whatever, man. Not worth it.
    Alright, my bad. Bye.
    Okay, weird. Bye.
    Fine. I'm out.
  `),
  S({ sex: 'f' }, `
    Please just leave me alone.
    I'm walking away now. Don't follow me.
    Okay. I'm going. Please don't.
    I don't want any trouble from you.
    I'm going to call someone if you keep this up.
  `),
  S({ sex: 'm' }, `
    Alright, pal. No harm done. I'm going.
    Fair enough. I'll get out of your way.
    I'm not fighting you, mate. Bye.
    Easy. I'm going.
  `),
  S({ temper: 'calm' }, `
    Okay. Let's both just calm down. I'm going.
    I don't think we need to do this. Have a good one.
    Bad day? Fine. I'll leave you to it.
    It's not worth either of our time. Bye.
  `),
  S({ warmth: 'warm' }, `
    Hey, I hope your day gets better. Really.
    I'm going. I hope whatever's wrong sorts itself out.
    Sorry. Okay. Take care of yourself.
  `),
];

export const SQUARE_UP: LineSet[] = [
  S(undefined, `
    You want to go? Let's go.
    Wrong person, wrong day.
    Alright, you asked for it.
    Say that again. I dare you.
    Oh, you're done.
    Put 'em up.
    Right. That's it.
    Come on, then.
    You want some? Come here.
    I've had enough of you.
    You picked the wrong one.
    Okay. Let's do this.
    Big mistake, mate.
    I'm not walking away from that.
    Go on, then. Try it.
    You think I'm scared of you?
    Right, come here.
    You're going to regret that.
    That's the last thing you say to me.
    Fine. You want a fight, you've got one.
    Step up, then.
    I'm going to shut you up.
    Okay. Hands up.
    You don't talk to me like that.
    Let's sort this out right now.
    I've been waiting for someone like you all day.
    Nobody talks to me like that.
    Come on. What are you waiting for?
    Say it to my face. Closer.
    Okay, tough guy. Let's see it.
    Right. You and me.
    I'm not backing down.
    Go on. First one's free.
    You've been asking for it.
  `),
  S({ temper: 'hot' }, `
    That's it. You're getting it.
    I'll knock your teeth out.
    You've done it now.
    I swear I'll flatten you.
    Oh, I'm going to enjoy this.
    You've got some nerve. Come here.
    I'm going to make you sorry.
    I've had a bad week. Thanks for volunteering.
  `),
  S({ age: 'old' }, `
    I may be old but I can still swing.
    Come on, then, sonny. I boxed in the army.
    You think I won't? Try me.
    I've knocked down bigger men than you.
    I'll teach you some manners myself.
  `),
  S({ age: 'young' }, `
    Bro, you want to go? Let's go.
    You're actually asking for it.
    Okay, you're done, man.
    Come on, then. Do something.
    Say it again. Go on.
  `),
  S({ sex: 'f' }, `
    You think because I'm a woman I won't? Come here.
    Right. You picked the wrong girl.
    Say it again and see what happens.
    I've got brothers. I know how to do this.
    Oh, you're brave. Let's see how brave.
  `),
  S({ sex: 'm' }, `
    Come on, then, big man.
    Right, mate. Outside. Oh, we are outside.
    You want to take this further? Fine.
    Let's go, pal.
  `),
];

export const PULL_GUN: LineSet[] = [
  S(undefined, `
    Back up. Now. I mean it.
    You picked the wrong guy.
    I'm not playing with you.
    One more step.
    Walk away. Right now.
    See this? Yeah. Back off.
    Go on. Say it again.
    I don't want to use this. Don't make me.
    Get away from me.
    Turn around and keep walking.
    You still feel tough?
    I said back off.
    Not another word.
    Move. Now.
    This is your last chance to leave.
    Hands where I can see them. Walk away.
    You thought I was easy? Think again.
    Keep your distance.
    Leave. Before this goes somewhere bad.
    I'm not scared of you.
    You've got three seconds.
    Go. Go on. Get lost.
    I've had a bad day. Don't add to it.
    Don't come any closer.
    You really want to do this?
    I'm asking you nicely. Leave.
    Step back from me.
    Walk away and we forget this.
    Easy. Nice and slow. Away from me.
    You talk a lot for a man looking at this.
  `),
  S({ temper: 'hot' }, `
    Say one more word. Please.
    You want to see if I'll do it?
    Go ahead. Try me.
    I've been waiting for an excuse.
    You think I won't? Test me.
    Keep talking. See what happens.
    I'm done being nice.
    I'll put you down. I swear.
    You're not the first loudmouth I've dealt with.
    Look at this and tell me you're still tough.
  `),
  S({ temper: 'calm' }, `
    I don't want trouble. But I'm not going to be pushed around either.
    I'm going to ask you once to leave.
    Let's both just walk away. You first.
    Nobody needs to get hurt here.
    I carry this for people like you. Please go.
    Easy. No need for this to go any further.
  `),
  S({ age: 'old' }, `
    I've had this since before you were born. Off you go.
    I'm an old man, not a stupid one. Back off.
    I've got nothing to lose, son. Think about that.
    Go home, boy.
    I've seen men like you come and go. Mostly go.
  `),
  S({ age: 'young' }, `
    Bro. Look. Walk away.
    You want it? Seriously?
    Yo, back up. I'm not joking.
    Move, man. Now.
    You're not so loud now, are you?
  `),
  S({ sex: 'f' }, `
    I carry this for a reason. Back off.
    You thought I'd scream? Get away from me.
    Leave. Right now. I'm not asking again.
    I'm a woman alone in this city. Of course I've got one. Go.
    Don't come any closer to me.
  `),
  S({ sex: 'm' }, `
    You're done, pal. Turn around.
    Go on, keep walking, mate.
    You picked the wrong man today.
    Now who's laughing?
  `),
  S({ time: 'night' }, `
    It's late and it's dark. Nobody's coming. Walk away.
    Wrong night for this. Go.
  `),
];

/** The player's first insult. */
export const YOU_PROVOKE_1: LineSet[] = [
  S(undefined, `
    Nice shoes. Did you lose a bet?
    You walk like a shopping cart with a bad wheel.
    What are you looking at?
    Move. You're in my way.
    Is that your face or are you holding it for someone?
    You look like a parking ticket.
    Did you get dressed in the dark?
    You're standing in my spot.
    Nice haircut. Who did it, your enemy?
    You always this slow?
    What's your problem?
    You look lost. Go be lost somewhere else.
    Get out of the way.
    You smell like a bus.
    Something funny?
    You talk to everyone like that?
    You look like you've never had a good day.
    Watch where you're going.
    Do you ever stop talking?
    Nice jacket. Was it free?
    You've got a face for radio.
    Who let you out?
    You're blocking the pavement.
    You look like a wet weekend.
    You lost, or just stupid?
    Hey. Yeah, you. What's with the face?
    Did your mum dress you?
    You walk like you own the street.
    Get a move on.
    You've got a very punchable look.
    Is it hard being that boring?
    You look like you need a nap and a better personality.
    Who asked you?
    Move it.
    I've seen happier faces on a fish.
    What are you staring at me for?
    You always look this miserable?
    You know you're ugly, right?
    Your shoes are untied. Made you look.
    You're in the way. Again.
    You've got a stupid look on your face.
    You dropped something. Your dignity.
    Why are you walking so slow?
    Do you practise being annoying?
    Nice hat. Is it a joke?
    You look like you sell insurance.
    Can you not stand right there?
    You're boring me already.
    Are you always this miserable?
    You look like you've had a rough week. Good.
  `),
  S({ age: 'old' }, `
    Move it, grandpa. Some of us have places to be.
    Shouldn't you be at home by now?
    Walk faster or get off the pavement.
    Did they let you out of the home for the day?
  `),
  S({ age: 'young' }, `
    Shouldn't you be in school?
    Nice outfit, kid. Did you buy it with your pocket money?
    Look at you. Think you're cool?
  `),
  S({ sex: 'f' }, `
    What's the face for?
    Nice bag. Bit much, isn't it?
  `),
  S({ sex: 'm' }, `
    You trying to look tough? It's not working.
    Nice shirt, pal. Did it come with the lunchbox?
  `),
];

/** The player again. */
export const YOU_PROVOKE_2: LineSet[] = [
  S(undefined, `
    I said, what are you looking at?
    You deaf? I'm talking to you.
    Go on, say something.
    You got a problem with me?
    Walk away. I dare you.
    I've met friendlier pigeons.
    Don't ignore me.
    I asked you a question.
    Yeah, I'm still talking to you.
    You think you're better than me?
    Look at me when I'm talking to you.
    What, too scared to answer?
    Got nothing to say now?
    You heard me the first time.
    Don't walk off. I'm not done.
    Say it to my face.
    You're a real piece of work.
    You think I'm joking?
    Bet you're all talk.
    Come on. Say something back.
    I'm not leaving till you answer me.
    What's wrong? Cat got your tongue?
    You're pathetic, you know that?
    Everyone round here's like you. Useless.
    You're making me angry now.
    Still standing there? Brave.
    I'm getting really tired of you.
    You want to keep looking at me like that?
    Did I stutter?
    You're the worst thing on this street.
    Answer me.
    Don't roll your eyes at me.
    Keep looking. See what happens.
    You think you're clever?
    I can do this all day.
    What did you just say?
    Don't laugh at me.
    You've got some nerve.
    Hey. I'm still here.
    You're going to wish you'd walked faster.
    Don't pretend you didn't hear me.
    I'm talking to you, genius.
    You think you're tough, don't you?
    Go on, walk off. That's what you do.
    You've got a real attitude problem.
    I don't like your face.
    You're not funny, you know.
    Say that again. Louder.
    You're really starting to annoy me.
    Keep pushing it.
  `),
  S({ age: 'old' }, `
    Don't wave your stick at me, old man.
    What are you going to do, write a letter?
    Go on, grandad. Tell me about the war.
  `),
  S({ age: 'young' }, `
    What, you going to post about it?
    Go on, film it, then.
    Run home to your mum.
  `),
  S({ sex: 'm' }, `
    Come on, big man. Do something.
    You going to cry, mate?
  `),
  S({ sex: 'f' }, `
    Don't give me that look.
    You don't scare me.
  `),
];

/** The player a third time: daring them. */
export const YOU_PROVOKE_3: LineSet[] = [
  S(undefined, `
    Last chance to say sorry.
    You want to do something about it?
    Hit me. Go ahead.
    Nobody's coming to help you.
    I'll be here all day.
    Go on. Take a swing.
    What are you going to do about it?
    I'm right here.
    You haven't got it in you.
    Do it. I dare you.
    Still nothing? Thought so.
    Come on. Show me.
    You're shaking. I can see it.
    Make a move or get lost.
    Go on, hit me. See what happens.
    You've got one more second.
    Nobody's watching. Do it.
    Prove me wrong.
    Try it. Just try it.
    Go on, I'll even let you have the first one.
    You're not going to do anything, are you?
    All mouth, aren't you?
    I'm waiting.
    Let's see what you've got.
    Go on. Make my day worse.
    Come at me, then.
    You'll do nothing. You always do nothing.
    I'm not moving. Your move.
    Right. That's it. You and me.
    Don't make me come over there.
    You've been asking for this.
    Say one more word.
    I've had enough of your face.
    Back down or step up.
    Last warning. Walk away or do something.
    Hands up, then. Let's go.
    You're going to regret this.
    Nobody's going to save you.
    Go on. Run. I know you want to.
    Your move, pal.
    Are you going to stand there all day?
    Just one swing. Come on.
    I've got nowhere to be. Do it.
    Everybody's watching you bottle it.
    Go on. Before I change my mind.
    Do something or shut up.
    I'm still waiting.
    You've got nothing, have you?
    Come on. Last time I'm asking.
    You really want to find out?
    I'm not going anywhere.
    Go on. Hit me and see what happens.
    Show me you've got a spine.
  `),
  S({ age: 'old' }, `
    Go on, old man. Take a swing. I'll wait.
    You're not going to do anything with those hands.
  `),
  S({ age: 'young' }, `
    Go on, kid. Hit me. I'll even close my eyes.
    You're not going to do anything. You're a kid.
  `),
  S({ sex: 'm' }, `
    Come on, man. Let's see it.
    Hit me, pal. Your best shot.
  `),
  S({ sex: 'f' }, `
    Go on, then. Do something.
    You going to slap me? Go on.
  `),
];
