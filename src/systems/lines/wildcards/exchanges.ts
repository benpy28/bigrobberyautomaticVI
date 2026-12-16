/**
 * Wildcard conversations (topic 'wildcard'): two wildcards, or a wildcard (a) and anyone (b).
 * All lines original to this game.
 */
import type { Exchange, When } from '../types';

const W: When = { job: 'wildcard' };

/** Turns alternate a, b, a, ... */
function talk(whenB: When | undefined, convs: string[][], extra?: When): Exchange[] {
  return convs.map((c) => {
    const e: Exchange = {
      when: extra ? { ...W, ...extra } : W,
      turns: c.map((t, i) => ({ who: i % 2 ? ('b' as const) : ('a' as const), t })),
    };
    if (whenB) e.whenB = whenB;
    return e;
  });
}

export const WILDCARD_TALK: Exchange[] = [
  // two wildcards
  ...talk(W, [
    ["I'm gonna be mayor.", "You can't be mayor. I'm gonna be mayor.", "We'll share it. You do mornings.", "I don't do mornings.", "Nobody does mornings. That's the problem with this city."],
    ["Did you see the moon last night?", "I saw two.", "There's only one.", "Not last night there wasn't."],
    ["I found a dollar.", "Where?", "On the ground.", "I've been looking at the ground all week. Nothing.", "You gotta believe, man."],
    ["Gary owes me money.", "Gary owes everybody money.", "Gary's a pigeon though.", "Even worse. Pigeons never pay."],
    ["I've got a business idea.", "Is it the dog hats again?", "It's dog shoes.", "Okay, that's actually good.", "I know. I know."],
    ["You hear the sirens?", "They're for me.", "They're not for you.", "They could be. I've done stuff.", "You stole a pretzel."],
    ["I'm on a cleanse.", "What are you cleansing?", "Everything. My aura. My thoughts.", "Your shirt?", "Not the shirt. The shirt's fine."],
    ["What time is it, you think?", "Late.", "Late what?", "Just late. In general."],
    ["I could take that guy.", "Which guy?", "Any guy.", "Not that guy. That's a statue.", "Especially that guy."],
    ["You still sleeping by the docks?", "Nah. Moved up. I'm by the bakery now.", "Fancy.", "Smells like bread all night. Living the dream."],
    ["I had the weirdest dream.", "Was I in it?", "You were a lamp.", "Was I a good lamp?", "Best lamp. Really warm."],
    ["Lend me five bucks.", "I've got a button.", "What's the button worth?", "To me? Everything.", "Keep the button."],
    ["They kicked me out of the cafe.", "Again?", "I was just telling the coffee how much I loved it.", "Loud?", "Medium loud. Coffee loud."],
    ["You think fish get bored?", "In the ocean? Nah. Too much going on.", "What about in a bowl?", "Bowl fish are philosophers, man."],
    ["I'm gonna run a marathon.", "When?", "Soon. I'm training.", "How?", "Mentally."],
    ["I've been awake for two days.", "Amateur. Three.", "Four.", "You were asleep on that bench yesterday.", "Resting my eyes. Awake inside."],
    ["Hey, you remember Doug?", "Doug from the fountain?", "That Doug. Fountain Doug.", "What about him?", "Nothing. Just thinking about Doug."],
    ["My mom called.", "You don't have a phone.", "She called out. From a window. I heard her.", "You don't live near your mom.", "Moms have range."],
    ["Okay, real talk. Are we doing okay?", "Define okay.", "Upright.", "Then yeah. We're crushing it."],
    ["I'm gonna get a job.", "Doing what?", "Being in charge.", "Of what?", "Doesn't matter. Just in charge."],
    ["That cop smiled at me.", "No he didn't.", "He did. Kind of. With his eyebrows.", "That's not a smile. That's a warning."],
    ["You want half my sandwich?", "What's in it?", "Mystery.", "My favourite.", "Mine too."],
    ["The fog's coming in.", "I love the fog.", "The fog hides everything.", "That's why I love the fog."],
    ["Hey, I wrote a song about you.", "What's it called?", "Hey, You.", "That's beautiful.", "It's mostly just me saying hey."],
    ["You ever think about getting a normal life?", "Every day.", "And?", "Then I see a pigeon with a fry and I forget."],
  ]),
  // wildcard and an ordinary person
  ...talk(undefined, [
    ["Hey, you want to invest in a boat?", "Not really.", "It's on land.", "Then it's not a boat.", "That's what makes it a great investment."],
    ["Excuse me. Do you believe in time?", "I believe I'm late for work.", "That's time talking. Don't let it boss you."],
    ["Nice shoes.", "Thanks.", "I'd trade you for mine.", "I'm good, thanks.", "Smart. Mine have been through a lot."],
    ["Do you know what day it is?", "Thursday.", "Thursday again?", "It's been Thursday since this morning, yeah.", "Wild."],
    ["Spare a dollar?", "Sorry, I don't carry cash.", "Me neither. Look at us. Twins.", "Okay then."],
    ["I'm gonna tell you something and you can't tell anybody.", "Okay?", "The traffic lights talk to each other.", "Sure they do.", "Red's in charge. Remember that."],
    ["Hey, can you take my picture?", "Where's your phone?", "No phone. Just remember me. Like this.", "Okay. Got it.", "Thank you. That means a lot."],
    ["You look tired.", "Long week.", "Mine's been a long month. Want to swap?", "I'll keep my week, thanks."],
    ["Hey. Hey. Settle this. Is a hot dog a sandwich?", "Definitely not.", "Thank you. I've been arguing with a seagull all morning."],
    ["I used to be famous, you know.", "Oh yeah? For what?", "Being here. Everybody knew me.", "They still might.", "Thank you. You get it."],
    ["Can I walk with you?", "I'm just going to the corner.", "Perfect. That's my favourite distance."],
    ["You want to hear a theory?", "Not especially.", "The hills are fake.", "They seem pretty real when I walk up them.", "That's exactly what the hills want you to think."],
    ["Hey, are you a cop?", "Nope.", "Good. Me neither. We're two not cops.", "Right. Sure.", "That's a club. Welcome."],
    ["I'll guard your car for five bucks.", "I don't have a car.", "I'll guard your feet then.", "Pass.", "Your loss. Great feet."],
    ["Have you seen a guy in a yellow hat?", "No, sorry.", "Good. Stay away from him.", "Why?", "He owes me a song."],
    ["I'm on a journey.", "Where to?", "The bakery. Then everywhere else.", "Good luck with that.", "Luck's for amateurs."],
    ["Hey, you dropped this.", "That's a leaf.", "It's a nice leaf.", "It's not mine.", "It is now. Gift."],
    ["Can you tell me how to get to the ocean?", "Just go downhill.", "Every hill?", "Pretty much every hill.", "That's the best advice I've ever had."],
    ["I'm practising being polite. Good afternoon.", "Good afternoon.", "How'd I do?", "Pretty good.", "I'm gonna do it to everybody now."],
    ["Hey, what do you do?", "I'm an accountant.", "I count things too. Pigeons. Mostly pigeons.", "Similar skill set, I guess."],
    ["Hey. Excuse me. Do you think I'm crazy?", "I don't know you.", "That's fair. That's very fair. Most people just say yes."],
    ["You smell that?", "Smell what?", "Opportunity.", "I think that's the bins.", "Round here that's the same thing."],
    ["Psst. Wanna buy a watch?", "Does it actually work?", "It looks great.", "But does it work?", "It looks really great."],
    ["Hey, I like your dog.", "I don't have a dog.", "Oh. Who's that, then?", "That's just a dog. He's not with me.", "He's with you now. He chose you."],
    ["Hey, give me a word. Any word.", "Umbrella.", "Umbrella. Okay. I'll think about that all day. Thank you."],
    ["Hey. I'm doing better.", "Better than what?", "Than last week.", "That's good.", "It's really good. You're the first person I told."],
    ["You got a light?", "I don't smoke.", "Me neither. Good for us.", "Then why'd you ask?", "Making friends."],
    ["Excuse me, are you famous?", "Not at all.", "You should be. You've got the face for it.", "Thanks, I think."],
    ["Can I tell you something sad?", "Uh, okay.", "My favourite bench got taken away.", "That's rough.", "It's okay. I've got a new one. Less comfy. More view."],
    ["Hey, race you to the corner.", "No thanks.", "Smart. I'd have won.", "Sure you would.", "I'd have tripped. But I'd have won."],
  ]),
  // night
  ...talk(undefined, [
    ["Hey. You can't sleep either?", "Just finished a shift.", "Me too. My shift was thinking. Twelve hours.", "Sounds exhausting.", "You have no idea."],
    ["The moon's following me.", "It follows everyone.", "Not like this. This is personal."],
    ["You hear that?", "Hear what?", "The city breathing.", "That's the fog horn.", "Same thing at night."],
  ], { time: 'night' }),
  // rain
  ...talk(undefined, [
    ["Love this weather.", "You're soaked.", "I'm thriving.", "You look cold.", "Thriving and cold. Both."],
    ["Can I share your umbrella?", "It's pretty small.", "I'm pretty small. Inside."],
  ], { weather: 'rain' }),
];

