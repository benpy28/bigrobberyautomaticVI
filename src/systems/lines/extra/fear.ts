/**
 * Extra fear lines: a gun out near them, running, cowering, hurt by someone else, police about.
 * Short and real: frightened people repeat themselves and do not make speeches.
 */
import type { Bank } from '../types';
import { L } from './util';

export const FEAR: Bank = {
  seeGun: [
    {
      lines: L(`
        Is that a gun?
        Whoa. Okay.
        Put that away, please.
        That's a gun. That's a real gun.
        Okay. I'm not looking.
        Please don't point that at me.
        Hey, hey. Easy.
        Why have you got that out?
        Oh no. No, no.
        Is that thing loaded?
        Can you put that away?
        I'm leaving. I'm leaving.
        Please, I've got nothing.
        Easy with that.
        Okay, I'm backing off.
        What are you doing with that?
        You're scaring people.
        Jesus. Okay.
        I'm walking away now.
        Keep it down, keep it down.
        Don't. Please.
        What's that for?
        I'm not a threat. Look.
        Not near me, please.
        Okay, I'll go the other way.
        Somebody's going to get hurt.
        Put it down, man.
        Please, put that away. There are kids round here.
        Are you serious?
        I'm minding my own business.
        Easy, easy, easy.
        Do you have to wave that about?
        That's not a toy.
        I'm going. Don't follow me.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh my lord. Put that away.
        Young man, that is a gun.
        I'm too old for this.
        Please. I'm just going to the shops.
        Oh, my heart. Oh, my heart.
        Put that thing away, son. Please.
        I've lived eighty years without one of those near me.
        I won't tell anyone. Just let me go.
        Oh dear. Oh dear, oh dear.
        Don't. I'm only little.
        My husband had one of those in the war.
        I can't run, you know. Please.
        I've no money. Just my pension card.
        What's the world come to.
        I'll just sit down here. I won't move.
        You put that away this minute.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh, love. Please put that away.
        I've got grandchildren. Please.
        Oh, sweetheart, no. Not that.
        You'll frighten someone to death with that, dear.
        My purse is empty. Honest.
        Oh, I'm shaking. Look at me.
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Steady, son. Nobody needs that out.
        I've seen what those do. Put it away.
        You don't scare me. Well. A bit.
        Easy, lad. Easy.
        Point that somewhere else, son.
        I'm not worth the bullet.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Is that real? Please tell me it's not real.
        No, no, no. Please.
        I'm literally just walking home.
        Please. I'm not even here.
        Okay, I'm going. I'm going.
        I'm scared. Please put it down.
        I'm calling my mum. No, I'm not. I'm not calling anyone.
        Don't look at me. Please.
        Why. Why would you have that out.
        This is not happening.
        Please, I just want to go home.
        I'm not doing anything. Please.
        Oh my god, okay, okay.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Yo. Yo, chill.
        Bro, put that away.
        Whoa, whoa. Easy, man.
        Nah. Nah, I'm out.
        Yo, that's real?
        Man, I didn't do nothing.
        Easy, bro, easy.
        Nah, man. Not my business.
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Please, I have children.
        Please, there are families here.
        What do you want? Just tell me.
        Put it down. Please.
        I don't want trouble. I'm leaving.
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        Whoa, pal. Easy.
        Hey, put that down, mate.
        Okay. I'm not doing anything.
        Calm down, buddy.
        Whatever this is, I'm not part of it.
        I'm walking away, alright?
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Big man with a gun. Real brave.
        You think that makes you tough?
        Point that at me and see what happens. Actually, don't.
        Put that away before someone takes it off you.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Not at this time of night. Please.
        I just want to get home.
        Oh no. Not tonight.
        Please, it's dark, I can't see where I'm running.
      `),
    },
    {
      when: { job: ['security'] },
      lines: L(`
        I'm not paid enough for this. Easy.
        Look, I'm just a guard. Put it down.
        Sir, I'm going to need you to put that away. Please.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        I've stitched up enough people who got near those. Put it away.
        Please. I see the end of that every shift.
        Please don't make me work tonight.
      `),
    },
    {
      when: { job: ['tourist'] },
      lines: L(`
        Gun? Please, no. I am on holiday.
        No, no, I am only visiting.
        Take the camera. Please. Only don't shoot.
      `),
    },
    {
      when: { job: ['teacher', 'parent'] },
      lines: L(`
        Put that down. There's a school round the corner.
        Please. I've got kids to pick up.
        There are children around. Please.
      `),
    },
  ],

  flee: [
    {
      lines: L(`
        Run!
        Help!
        Get away!
        Help me!
        Run! He's got a gun!
        Everybody run!
        Leave me alone!
        Somebody call someone!
        No, no, no!
        Get back!
        Help! Please!
        Get inside!
        This way!
        Go! Just go!
        He's crazy!
        Out of the way!
        Move, move!
        Get down! No, run!
        Keep running!
        Don't stop!
        Where do I go?
        Into the shop!
        Police! Police!
        Help! Anyone!
        Not me! Not me!
        Get off the street!
        Mind out! Run!
        Shoot! He's shooting!
        Go the other way!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Help! Somebody help an old lady!
        I can't run! Oh lord!
        Help! Oh, my legs!
        Oh, heavens, help!
        Oh no, my stick!
        Help me, please! Anyone!
        Wait for me!
        Oh my lord, oh my lord!
        Not at my age! Help!
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Leave me be!
        My knees! Help!
        Get away from me, you thug!
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Help! Somebody help!
        No! No! Help!
        Somebody call the police! Please!
        Help! He's got a gun!
        Oh my god, go!
        Wait! Wait for me!
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Run, bro!
        Yo, go, go!
        Nah, I'm out!
        Run! Go!
        He's mad! Run!
        Leg it!
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Where are my kids!
        Run! Get inside!
        Oh god, oh god!
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        Get back! Get back!
        Go! Go now!
        Get out of the street!
        Move it, move it!
        Get inside, everyone!
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Help! Is anyone out here?
        Run! It's dark, just run!
      `),
    },
    {
      when: { job: ['parent'] },
      lines: L(`
        Where's my son? Where's my son!
        Come here, come here! Run!
        Kids! Inside!
      `),
    },
    {
      when: { job: ['tourist'] },
      lines: L(`
        Help! Police! Where is police?
        Run! Run to the hotel!
      `),
    },
  ],

  cower: [
    {
      lines: L(`
        Please. Please.
        I'm not moving.
        Don't hurt me.
        Please, I'm begging you.
        I won't say anything.
        Just go. Please just go.
        I don't want to die.
        Please, no.
        I'm staying down. I'm staying down.
        Please leave.
        I'm not looking at you.
        I'm not a threat.
        Please go away.
        I've got nothing.
        I'll stay here. I promise.
        Don't shoot.
        Oh please, oh please.
        I'm sorry. I'm sorry.
        I'll be quiet.
        Okay, okay, okay.
        I'm down. Look, I'm down.
        Just take what you want.
        Please don't do this.
        I'm nobody. Really.
        Is it over? Please let it be over.
        I can't. I can't.
        Please let me go home.
        I won't move. I swear.
        I'm so scared.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Please. I'm old. I'm no trouble to anyone.
        I can't get up again if I get down. Please.
        Lord, keep me safe.
        Please, son. I've lived a quiet life.
        I'm too old to run. Please.
        Oh, my heart pills. Where are my pills.
        I won't tell a soul. Who would I tell?
        I'll stay right here. I can't go anywhere anyway.
        Please don't hurt me. I've got a cat at home.
        Oh, dear god.
        Go on, leave an old body be.
        I've seen wars. I never thought I'd see this.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh, please, love. I'm a grandmother.
        Please, dear. I just want to see my grandchildren again.
        Oh, sweet lord. Oh, sweet lord.
        I'm saying my prayers. Please.
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Go on, then. Leave me be.
        I'm staying down, son. Don't worry.
        Not like this. Please.
        My wife's expecting me home.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Please, I'm only nineteen.
        I want my mum.
        I'm not even here. Pretend I'm not here.
        Oh my god, please don't.
        I won't post anything. I won't tell anyone.
        I'm shaking. I can't stop shaking.
        Please just let me go.
        I don't know anything. I swear.
        I'm hiding. I'm hiding.
        Please, please don't look over here.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Please, man. Please.
        I'm not doing nothing, bro.
        Please don't, man.
        I ain't seen nothing.
      `),
    },
    {
      when: { age: 'adult' },
      lines: L(`
        I've got a mortgage and two kids. Please.
        Just go. Nobody saw anything.
        Please. My family needs me.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Just let me go home. Please.
        It's dark, I can't see you. I can't see anything.
      `),
    },
  ],

  hurtOther: [
    {
      lines: L(`
        Help me. Please.
        I'm hurt.
        Can someone help?
        I need a doctor.
        Call an ambulance.
        I'm bleeding.
        Please, help me up.
        Someone shot me.
        Oh, it hurts.
        I can't move my arm.
        Please, call someone.
        I think something's broken.
        Don't leave me here.
        Is it bad? Tell me if it's bad.
        I need help.
        Please, stay with me.
        Can you call for help?
        Oh god, there's so much blood.
        I don't feel good.
        Did you see who did it?
        Get me a doctor.
        Please, I can't get up.
        It came out of nowhere.
        It really hurts.
        I'm okay. No, I'm not.
        I need to sit down.
        What happened? What happened to me?
        Help. Please, I'm hurt.
        Stay. Please stay.
        I can't feel my leg.
        Someone hit me.
        Please, my phone. Call someone.
        Hospital. I need the hospital.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Help me, son. I've had a fall. No, worse than a fall.
        Please. I can't get up by myself.
        Oh, it hurts. Call my daughter.
        Help me, please. I'm not as young as I was.
        Please, someone. I can't manage on my own.
        I need my tablets. And a doctor.
        Oh, dear. I don't think I can stand.
        Please, love. Don't leave me here.
        At my age I'll never heal from this.
        Somebody call the hospital. Please.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Please help me. I'm hurt.
        Oh my god, I'm bleeding. I'm bleeding.
        I need my mum. Call my mum.
        Please don't go. Please.
        It hurts so much.
        Is it bad? Oh my god.
        Someone just attacked me.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Bro, help me. I'm hit.
        Man, I'm bleeding. Help.
        Call someone, bro. Please.
        Ah, man. It hurts.
      `),
    },
    {
      when: { sex: 'f', age: 'adult' },
      lines: L(`
        Please, help me. My kids are at home.
        Call an ambulance. Please, quickly.
        I've been hurt. Please.
      `),
    },
    {
      when: { sex: 'm', age: 'adult' },
      lines: L(`
        Mate. Help me. I'm hurt bad.
        Call an ambulance, pal. Please.
        I'm alright. I'm alright. I'm not alright.
      `),
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: L(`
        Pressure. Push here. Hard. Please.
        I know what this is. I need an ambulance now.
        Help me keep my leg up. Please.
      `),
    },
  ],

  copsNearby: [
    {
      lines: L(`
        Police again.
        What's going on?
        Something's happened.
        Cops everywhere today.
        That's a lot of police.
        Wonder what that's about.
        Sirens again.
        Busy day for them.
        I hope nobody's hurt.
        Not round here, surely.
        What now?
        Look at all the police.
        Something big, that.
        There's the helicopter again.
        They've been up all day.
        Must be serious.
        Can't get any peace.
        I'm staying inside tonight.
        Hope they catch him.
        They'll get him.
        That's the third one I've seen.
        Wonder who they're after.
        I didn't do it.
        Keep your head down.
        I'm not going that way.
        Where are they all going?
        That's been going on for an hour.
        Never a quiet day.
        Hope it's not my street.
        Did something happen?
        All this for one guy?
        Sounds close.
        Probably nothing.
        Can't hear myself think.
        Police are out in force.
        I'm going home.
        What's the world coming to.
        Wonder if it'll be on the news.
        Here they come again.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Sirens all day long. My poor ears.
        In my day you'd see one bobby a week.
        I hope they're catching somebody.
        I'll lock the door twice tonight.
        Oh, what's happened now?
        They're never there when you need them, then all at once.
        I'll ring my daughter. She worries.
        That helicopter's been keeping me up.
        This used to be a nice area.
        Look at them go. Young lads, all of them.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Oh my god, what's happening?
        I'm getting a taxi home tonight.
        Is it on the news? Someone check.
        That's scary.
        I'm texting my sister.
        Okay, I'm not walking that way.
        Why are there so many?
        I bet it's on social already.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Feds everywhere, man.
        Something's going down.
        Bro, look at that.
        Nah, I'm going the long way.
        They're looking for someone.
        Chopper's out. Mad.
      `),
    },
    {
      when: { minStars: 3 },
      lines: L(`
        They've closed off half the city.
        I've never seen this many police.
        Is that the helicopter? Again?
        There are roadblocks everywhere.
        Whoever they're after, they really want him.
        It's like a film out here.
        They said on the radio stay indoors.
      `),
    },
    {
      when: { minStars: 5 },
      lines: L(`
        Is that the army?
        Soldiers. In the street. Soldiers.
        This is insane. Are we at war?
        Who is this guy?
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Sirens at this hour.
        That helicopter light went right through my window.
      `),
    },
  ],
};
