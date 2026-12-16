/**
 * Extra knownWanted lines, by how wanted you are: 1-2 stars (a local news item), 3-4 (helicopters and
 * roadblocks), 5-6 (the whole city). Plain reactions: surprise, nerves, wanting you to go.
 */
import type { Bank } from '../types';
import { L } from './util';

export const KNOWN: Bank = {
  knownWanted: [
    {
      lines: L(`
        Wait. Is that you?
        Hang on. I know your face.
        You're the one, aren't you?
        Oh. It's you.
        I don't want any part of this.
        Please just keep walking.
        You shouldn't be here.
        I'm not going to say anything.
        Don't come any closer, okay?
        I knew it was you.
        Oh no. Not you.
        I haven't seen you. Alright?
        You need to go.
        Leave me out of it.
        They're looking for you, you know.
        Please, I've got enough problems.
        I'm going to pretend I didn't see you.
        Of all the people to bump into.
        I'm not getting involved.
      `),
    },
    {
      when: { maxStars: 2 },
      lines: L(`
        Weren't you on the news this morning?
        Somebody said the police were asking about you.
        My neighbour said they're looking for someone like you.
        You look a lot like the man on the radio.
        They put out a description. It sounded a lot like you.
        You know there's police asking round about you?
        I heard a cop describe you to the man at the shop.
        You're that guy. From earlier. With the police.
        I won't lie, you look like trouble today.
        You've got that look. Like someone's after you.
        Are the police after you? You can tell me. Actually, don't.
        You were in that thing earlier, weren't you.
        My mate saw you running from the cops.
        I heard about you on my lunch break.
        If I were you, I wouldn't hang about.
        A cop just drove past asking about a man in your sort of jacket.
        I'm sure it's nothing. But they're asking about you.
        Small thing, was it? Hope it was a small thing.
        Look, I'm not judging. But they're looking.
      `),
    },
    {
      when: { minStars: 1, maxStars: 2, age: 'old' },
      lines: L(`
        Aren't you the young man from the local news?
        You've been a naughty boy, haven't you.
        I heard the police on my scanner. Sounded like you.
        My wife said she'd seen you on the telly.
        I won't tell anyone. I'm too old to be a witness.
        You ought to hand yourself in, son.
      `),
    },
    {
      when: { minStars: 1, maxStars: 2, age: 'young', sex: 'f' },
      lines: L(`
        Wait. Are you that guy from the group chat?
        My friend literally just sent me a photo of you.
        Okay, you're kind of famous today.
        Someone posted about you. Are you okay?
        Oh my god, are the police looking for you?
        I'm not going to say anything. Probably.
      `),
    },
    {
      when: { minStars: 3, maxStars: 4 },
      lines: L(`
        There's a helicopter looking for you. Right now.
        They've got roadblocks up. For you.
        Every police car in the city is after you.
        You're the one they've got the helicopter out for.
        Your face is on every screen in the bar.
        I can hear the sirens. Are they for you?
        They stopped every car on my street looking for you.
        Please go. They'll think I'm with you.
        If they see me talking to you, I'm in trouble too.
        I've got nothing to do with this. Nothing.
        They said on the radio you're dangerous.
        Walk away. Slowly. Please.
        You're all over the news. All over it.
        Half the city's looking for you.
        I don't want to be in the crossfire.
        Is it true what they said you did?
        They said not to approach you. So I'm not.
        Get away from my shop. Please.
        They closed the bridge because of you.
        I'm not going to scream. Just go.
        You've got some nerve, walking about.
        The police were here ten minutes ago. Looking for you.
        I saw your picture at the bus stop. On the screen.
        You can't stay here. They'll be back.
        Please. My family lives here.
      `),
    },
    {
      when: { minStars: 3, maxStars: 4, age: 'old' },
      lines: L(`
        Oh lord. You're the one from the television.
        They said lock the doors because of you.
        Please, son. I've got a bad heart.
        I don't want trouble. I'm on my way home.
        My grandson says you're famous. I said infamous.
        I'll go inside now. I'll stay inside.
        Please don't. I'm just an old person.
        The whole street's been talking about you.
      `),
    },
    {
      when: { minStars: 3, maxStars: 4, sex: 'f', age: ['young', 'adult'] },
      lines: L(`
        Oh my god, you're him. You're actually him.
        Please. I'm on my own. Just walk past.
        I'm not going to call anyone. I swear.
        Please don't come near me.
        I've seen your face all day. Please go.
        They said you've got a gun. Have you got a gun?
      `),
    },
    {
      when: { minStars: 3, maxStars: 4, sex: 'm' },
      lines: L(`
        Mate, you are in so much trouble.
        You need to get off the street, pal.
        Not my business. Not my business at all.
        Whoa. You. Keep walking, buddy.
        Look, I've got kids. I didn't see you.
        Fair play for getting this far, but go.
      `),
    },
    {
      when: { minStars: 5 },
      lines: L(`
        The army's out. The actual army.
        There are soldiers on the corner looking for you.
        Please. They'll shoot everyone near you.
        You're the reason they shut the city down.
        I can hear the tanks. The tanks.
        This is the guy. This is the guy.
        You're the most wanted man in the city.
        Run. Just run. Get away from me.
        The whole city is looking for you.
        Please, please, please go.
        They said you'd killed police. Is that true?
        You're never getting out of this, you know.
        There's no hiding from this. Not now.
        My phone keeps buzzing with alerts about you.
        They've got a warning on every channel.
        I'm not even breathing near you.
        How are you still walking around?
        Go! They're everywhere!
      `),
    },
    {
      when: { minStars: 5, age: 'old' },
      lines: L(`
        In all my years I've never seen the soldiers out.
        Please. I lived through one war. I don't want another.
        Oh, dear god, it's you.
        They've got soldiers by my flat because of you.
      `),
    },
    {
      when: { minStars: 5, age: 'young', sex: 'f' },
      lines: L(`
        Oh my god. Oh my god, it's him.
        Please. Please, I'm just a student.
        My whole feed is you. Please don't hurt me.
        I'm not filming! I'm not filming!
      `),
    },
    {
      when: { temper: 'hot', minStars: 1, maxStars: 2 },
      lines: L(`
        I hope they catch you.
        Go on. Get lost before I shout for them.
        People like you ruin this city.
        I'll call them myself if you don't move.
      `),
    },
    {
      when: { warmth: 'warm' },
      lines: L(`
        Whatever it is, you look like you need a break.
        I don't know what you did. Be careful, okay?
        Take care of yourself. Seriously.
        I won't say anything. Just get somewhere safe.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Out at night with half the city looking for you?
        Go home. Wherever that is now.
        I'm walking the other way. Night.
      `),
    },
  ],
};
