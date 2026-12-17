/**
 * T and G to someone who remembers a particular thing you did (not a killing in their place: that's
 * survivors.ts): they saw you kill in the street or kill an officer, you shot them earlier, they saw
 * a robbery, you mugged them, they saw you take a car / run someone down / crash / blow something up /
 * tear through a chase; or the good side: you saved them, you bought from them, they saw you on the news.
 */
import type { Bank } from '../types';
import { L } from '../extra/util';

export const SIGHTINGS: Bank = {
  talkSawKilling: [
    {
      lines: L(`
        I saw you. Out there on the street. I saw what you did to that man.
        Don't come any closer. I watched you kill someone ten minutes ago.
        You're talking to me like a normal person. You're not a normal person.
        I was across the road. I saw him go down. I saw you walk away.
        How do you just stroll around after something like that?
        You want directions? You want the time? You killed someone!
        I've been sitting on this bench since. I can't get up. My legs won't.
        I'm not going to make trouble. I just want to go home.
        Please. Whatever you think I saw, I didn't. I didn't see a thing.
        I keep seeing him fall. Over and over. You did that to me too.
        The police asked everyone to stay. I'm staying. Unlike you.
        You need to leave. People are watching you. I'm watching you.
        I thought it was fireworks. Then he didn't get up.
        Talk to someone else. Anyone else. Not me.
        I'm going to remember you forever. I don't want to. But I will.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        You killed {victim}. Right there on {place}. In the daylight.
        {victim} was walking {his} dog. The dog's still sitting there waiting.
        That was {victim}. {he} fixed my bike once for free. You shot {him} like a stranger.
        You used the {weapon}. I heard it. I'll hear it in my sleep.
        I knew {victim} from the bus stop. Every morning, same bus. Not tomorrow.
        Everyone on {place} saw you do it. Everyone.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You've got some nerve, talking to me after what I saw you do.
        I gave your description already. Every detail. Good luck.
        Go on, shoot me in front of all these people. Make it two.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        I saw that. I see everything. People think I'm not paying attention. I'm ALWAYS paying attention.
        You and me, we're going to have a long chat about life choices. Not today. You'd win today.
      `),
    },
  ],

  talkSawCopKilled: [
    {
      lines: L(`
        You shot a police officer. You know they'll never stop now. Never.
        I saw that cop go down. I've never seen a cop go down.
        Every officer in the city is coming here. You know that, right?
        He had a radio on his shoulder. It kept talking after he stopped.
        You killed a policeman and you want to chat? Are you out of your mind?
        Please, I don't want to be anywhere near you when they come.
        I'm not on your side. I'm not on anyone's side. I'm just scared.
        They'll put your face on every screen in the city.
        His partner was screaming his name. I'll never forget that.
        There's going to be a helicopter. Then another one. Then the army.
        I'm just going to stand behind this car until it's over.
        I don't hate cops. I don't love them. But nobody deserves that.
        You've made the whole city your enemy. Do you understand that?
        That was somebody's dad. They all are. Somebody's dad.
        I'm walking away. Don't follow me. They'll think I'm with you.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        You shot {victim}. I read {his} name off {his} chest while {he} was lying there.
        {victim}. {he} gave my kid a sticker last week at the school fair.
        Officer down on {place}. I'll hear the radio say that forever.
      `),
    },
  ],

  talkShotByYouEarlier: [
    {
      lines: L(`
        You. You're the one who shot me. You don't even remember, do you?
        Look at my arm. Look at it. That was you. Twenty minutes ago.
        I've got your bullet in a plastic bag. The nurse gave it to me. Want it back?
        Stay away from me. You did this to me already. Once is enough.
        I'm limping because of you. I'll limp to the police station to report you.
        You hurt me and you walk up to say hello? Unbelievable.
        I can still feel where it went in. It throbs when I see you.
        Please don't. I can't take another one. I really can't.
        I was lucky, the paramedic said. Lucky. Imagine that word after you.
        I keep checking for blood. Even now. You did that to me.
        I've been sitting in shock for half an hour and you come strolling back.
        I'm going home. Don't follow me. I'm begging you, don't follow me.
        You know what the worst part is? You didn't even look at me when you did it.
        My jacket's ruined. My arm's ruined. My week's ruined. Happy?
        If you've come to finish it, just do it. I'm tired.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        You've got a nerve. You shot me, and now you want to talk? Talk to my lawyer.
        Come back to see your handiwork? I'll show you. Look at the stitches!
        I'll heal. You won't. Whatever's wrong with you doesn't heal.
      `),
    },
    {
      when: { job: 'wildcard' },
      lines: L(`
        Hey! Remember me? You shot me! I'm FINE! I'm better than fine! I'm a medical miracle!
        That's my shooter! My personal shooter! Everybody, this is the guy!
      `),
    },
  ],

  talkSawRobbery: [
    {
      lines: L(`
        I was in there. I was in the shop when you did it. I had a basket in my hand.
        You held the place up. I hid by the freezers. I counted the peas.
        I'm not saying anything. I didn't see your face. Officially.
        You robbed that poor man and now you want to talk to me?
        I dropped all my shopping. Eggs everywhere. Thanks for that.
        He was shaking so badly he couldn't open the drawer. Did you see that?
        Keep the money. Just keep away from me.
        I saw everything from the coffee machine. Everything.
        I've never been in a robbery before. I always wondered what I'd do. I froze. Like a statue.
        The clerk cried after you left. Did you know that? He sat down and cried.
        Please. I've got nothing on me but a loyalty card.
        You looked right through me. Like I was furniture.
        I'm still holding the same can of soup. I haven't put it down.
        How much did you even get? Was it worth it? It can't have been worth it.
        Everybody in there will be talking about you for years.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        I was at {place} when you robbed it. Third aisle. You walked right past me.
        You robbed {place}. My {place}. I've gone there every day since I was a kid.
        You did {place} with a {weapon}. Over a till that holds maybe three hundred.
        The guy at {place} has a newborn. He showed me a picture. Before you came in.
      `),
    },
    {
      when: { role: 'clerk' },
      lines: L(`
        Not you. Not again. There's nothing left in there, I already gave you everything.
        I know your face. I'll never forget your face. Please just go.
        The boss is going to dock me for this. For you. Do you get that?
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Robbing a corner shop. Big man. Real big man.
        You scared an old lady half to death in there for pocket money.
      `),
    },
  ],

  talkMuggedByYou: [
    {
      lines: L(`
        You took my wallet. You've already got my wallet. What else do you want?
        That's the guy. That's the guy who robbed me. Please, I've got nothing left.
        You've got my bank cards. My library card. My kid's photo. Can I have the photo back?
        I gave you everything. Everything I had. Leave me alone.
        You mugged me an hour ago and now you're making conversation?
        I had to walk home. You took my bus fare.
        I've cancelled the cards. So enjoy that, whatever's left.
        Keep the money. But that wallet was my dad's. It was my dad's.
        I've been jumping at shadows since. Every shadow is you.
        Please. Not twice. Nobody gets mugged twice in one day. Please.
        I told the police you were taller. I don't know why I did that.
        My hands still won't stop shaking. Look. Look at them.
        You got forty dollars. Forty. I hope it was worth my whole week.
        I keep thinking about that gun. How close it was. How easy.
        Go away. Go away or I'll scream. I've been practising.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Oh, you've come back for my shoes as well, have you?
        Give me my wallet back. Right now. I don't care about your gun anymore.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You robbed an old man, and you can't even look me in the eye.
        My pension was in that purse. My whole month.
      `),
    },
  ],

  talkSawCarTheft: [
    {
      lines: L(`
        I saw you take that car. Just so you know. I saw it.
        That wasn't your car. I watched you get into it like you owned it.
        You stole a car right in front of me. Do you think I'm blind?
        The owner came out ten seconds later. You should have seen his face.
        Not my business. Not my car. Just saying I saw it.
        I'm not going to say anything. Probably. Depends on the day I'm having.
        Smooth. I'll give you that. You were in it before I'd even looked up.
        The alarm's still going in my head. That awful whoop.
        I've got that car's owner on speed dial. Kidding. Or am I?
        You know they've all got trackers now, right? Every one of them.
        Whose was it? Did you even check whose it was?
        Hot-wiring a car on a Tuesday afternoon. Very bold.
        I've had my car stolen. It's horrible. You're horrible.
        You won't get far. Somebody's phoning it in right now.
        Do you just do that? Pick a car and take it?
      `),
    },
    {
      tier: 'good',
      lines: L(`
        That {colour} {car}. I saw you take it. The {colour} one.
        You stole a {car}? Of all the cars on the street. A {car}?
        The {colour} {car}, plates starting {plate}. I wrote it down. Just so you know.
        You took that {car} like you'd done it a thousand times.
        A {colour} {car}. My uncle had one. He loved that thing. He'd hate you.
        Nobody steals a {car}. Nobody. What are you, a collector?
        The guy who owned that {car} washes it every Sunday. Every Sunday.
      `),
    },
    {
      when: { job: ['mechanic', 'cabbie', 'courier'] },
      lines: L(`
        That {car} you took pulls left. Bad tracking. Thought you should know before you crash it.
        I know cars. I know you didn't have the keys. Nobody starts a {car} that fast with keys.
      `),
    },
  ],

  talkSawRunOver: [
    {
      lines: L(`
        You ran that man down. You didn't even brake. I watched you not brake.
        I heard the thump. I'll hear that thump forever.
        He went right over the bonnet. Right over it.
        Don't come near me. You drive at people. I saw you drive at people.
        She was on the crossing! She was on the crossing!
        You could've stopped. There was room. You could've stopped.
        I was waiting for the green man. Then he wasn't there anymore.
        How fast were you going? Do you even know?
        There's a shoe in the road. Just a shoe. I keep looking at it.
        I'm never crossing that road again. Never.
        Is he alive? Do you even care if he's alive?
        You used a car like a weapon. You know that's what they'll say.
        I had to jump. I had to jump out of your way. I'm forty-six.
        Get away from me. You're dangerous. You're actually dangerous.
        Everyone saw. The whole street saw what you did.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        You hit him with a {colour} {car} and kept going. I saw the whole thing.
        A {car}. You ran him over in a {car}. I'll tell them exactly that.
      `),
    },
  ],

  talkSawCrash: [
    {
      lines: L(`
        Was that you? That crash? Are you okay? You don't look okay.
        You hit that so hard I felt it in my teeth.
        That was the loudest thing I've ever heard. Metal and glass everywhere.
        I thought you were dead. Honestly. I thought nobody could walk away from that.
        You should get checked. You might have whiplash. You probably have whiplash.
        Who taught you to drive? Seriously, who? I want to have words.
        There's still bits of your car on the road. Like a trail.
        You came round that corner like the road owed you money.
        My dog barked at that crash for ten minutes.
        I was about to cross. Then I wasn't. Thanks for that.
        You took out a lamp post. A whole lamp post.
        I filmed it. Sorry. Reflex. It's a really good video.
        Do you know your bumper's back there? Just lying there?
        Are you drunk? You're not drunk. Then what was that?
        Every car alarm on the block went off at once. Impressive.
      `),
    },
    {
      tier: 'good',
      lines: L(`
        That {colour} {car}'s finished. You know that, right? Write it off.
        You folded a {car} like a paper napkin. I didn't know they did that.
      `),
    },
  ],

  talkSawBlast: [
    {
      lines: L(`
        That was you. That explosion. I felt it in my chest.
        My ears are still ringing. Say that again, louder. Actually, don't.
        You blew it up. You actually blew it up. Who has explosives?
        There's smoke all over the street. You did that.
        I thought it was a gas main. Then I saw you walking away from it.
        Every window on the block rattled. Every single one.
        Fire everywhere. I've never seen a car burn like that. Like a bonfire.
        People were screaming. Did you hear them? Over all that noise?
        There's a black mark on the road the size of a living room.
        My hair smells of smoke. My coat. My everything.
        Why would anyone blow up a car? What did it ever do?
        I hit the ground so fast I tore my trousers.
        You're mental. You're actually mental. I mean that clinically.
        The fire brigade's going to be here all night.
        Bits of it came down on the roofs. On the roofs!
      `),
    },
  ],

  talkSawChase: [
    {
      lines: L(`
        That was you! In the chase! I saw you go past with half the police in the city behind you!
        You drove right past me. Sideways. Who drives sideways?
        I watched the whole chase from the window. Better than telly.
        You nearly took me out. Then a police car nearly took me out. Busy afternoon.
        How did you lose them? Seriously. Asking for a friend.
        You were on the pavement. On the pavement! I was on the pavement!
        I heard the sirens and thought, here we go. And there you went.
        Was that you who flew off the hill? You were in the air. Actually in the air.
        Every cop car in the city went down this street. Every one.
        I dropped my sandwich. You owe me a sandwich.
        You drove through the market like it wasn't there. It was there.
        The helicopter was right over my house. Thanks for that.
        You must be good, or lucky. Or both. Or crazy.
        You took that corner and I swear two wheels came off the ground.
        Does your car always smoke like that? From the tyres?
      `),
    },
    {
      tier: 'good',
      lines: L(`
        A {colour} {car}! That was you in the {colour} {car}, wasn't it? Sliding round the corner?
        You did all that in a {car}. A {car}! I thought those were for school runs.
        You put a police car into a wall. I saw it. I'm not saying I didn't enjoy it.
        The chopper lost you behind the tower. Everyone on the street was cheering. Well. Some people.
        You went {heading} so fast the leaves followed you.
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Bro. BRO. That drift. I got it on video. You're going to be famous. Well. Arrested. Then famous.
        That was the sickest thing I've ever seen in real life. Don't tell my mum I said that.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        You drive like my late husband. He's late because he drove like that.
        All that noise. In my day the police rode bicycles and that was plenty.
      `),
    },
  ],

  talkSavedByYou: [
    {
      tier: 'good',
      lines: L(`
        You're the one who stopped him. I didn't get to say it properly. Thank you.
        I'd have lost everything if you hadn't stepped in. Everything. My laptop, my keys, my mum's ring.
        I keep telling people about you. They don't believe me. A stranger, just like that.
        I owe you. I don't know what I can give you, but I owe you.
        My hands are still shaking, but in a good way now. Because of you.
        Can I buy you a coffee? A meal? A car? Not a car. A coffee.
        You didn't have to do that. Most people walk past. You didn't.
        I called my sister. I told her a hero helped me. She laughed. I didn't.
        I thought nobody would help. Then you did.
        People like you are why I haven't moved out of this city.
        If you ever need anything, I work at the bakery on the corner. Free bread for life.
        I was so scared I forgot to breathe. Then you were there.
        I'll pass it on. Someday I'll do it for someone. Promise.
        Do you do that a lot? Save people? You looked like you'd done it before.
        Thank you. Seriously. I'll never forget your face. In the good way.
      `),
    },
    {
      when: { minStars: 1 },
      lines: L(`
        I don't care what the police say about you. You helped me. That counts.
        They're looking for you, aren't they? I didn't see you. You were never here.
      `),
    },
  ],

  talkPaidByYou: [
    {
      lines: L(`
        Thanks again. Not many people say please in here anymore.
        You've got good taste. That was the last one in stock.
        Come back anytime. Seriously. You're one of the nice ones.
        Enjoy it. And tell your friends. We need the business.
        Nice doing business. You paid in cash, too. Old school. I like it.
        Anything else catch your eye? I'll do you a deal. For you.
        Most people grab it and go. You actually said thank you.
        I'll put a good word in with the boss. He's me. Good word.
        You made my day, honestly. First real sale all morning.
        If it breaks, bring it back. I'll sort it. No receipt needed.
        Customers like you keep the lights on. Literally. The bill's due Friday.
        Hope it works out for you. Whatever you need it for.
        Back so soon? Didn't scare you off, then.
        I remember you. Good customer. Rare thing these days.
        That's me paid for lunch. Cheers.
      `),
    },
  ],

  talkOnTheNews: [
    {
      lines: L(`
        Hang on. You look exactly like the guy on the news. The one they're talking about.
        I've seen you. On the telly. Last night. Haven't I?
        My neighbour showed me a video of someone who looks just like you.
        You're not... no. You can't be. Can you?
        The news said the man was "of average build". You're of average build.
        I'm not saying it's you. I'm saying you should maybe get a hat.
        Everyone's talking about that thing on the news. You look like the sketch. Uncanny.
        You've got a famous face, you know. Not in a good way.
        I don't want any trouble. I just recognise you. That's all. Recognising isn't trouble.
        Were you on the radio this morning? Your description was, anyway.
        My mum would cross the street if she saw you. She watches a lot of news.
        Funny. They said on the news he was taller. You're shorter.
        I'm going to pretend I didn't notice. You pretend I didn't notice.
        You're the one, aren't you. From the bulletin. The one with the car.
        Breaking news. That's what you look like. Breaking news.
      `),
    },
    {
      when: { job: 'journalist' },
      tier: 'good',
      lines: L(`
        I write for the evening edition. You're on page two. Want to give a quote? No? Worth asking.
        You're the story. You know that? Every desk in the newsroom has your description taped up.
      `),
    },
  ],

  provokeWitness: [
    {
      lines: L(`
        Oh, and now you're insulting me? I saw what you did. Go away.
        Pick on someone who didn't just watch you commit a crime.
        You think I'll forget what I saw if you shout at me? I won't.
        I'm not going to argue with a thief.
        Leave me alone. You've done enough today.
        Mouth off all you like. I'm still telling them what I saw.
        I'm not scared of you. Well. A bit. But I'm not showing it.
        You're making it worse for yourself. You know that?
        Go on, add rudeness to the list. It's a long list.
        I'm walking away. Insult my back.
        I'd rather talk to the pigeons. They haven't robbed anyone.
        You don't scare me with words. Just with everything else.
        Charming. Absolutely charming. Stealing and swearing.
        I've got your description and now your manners. Lovely.
        Don't talk to me. You're a criminal and I'm late.
      `),
    },
    {
      when: { temper: 'hot' },
      tier: 'good',
      lines: L(`
        Say that again. I saw you take that {colour} {car} and I'm not scared of you.
        You want to start with me? After robbing {place}? Come on then.
        Big talk from a car thief. Real big.
        I'll give you something to shout about. Back off.
      `),
    },
  ],
};
