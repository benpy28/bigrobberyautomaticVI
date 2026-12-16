/**
 * Extra lines for thinner keys: clerks thanking you by shop, people ending or refusing a chat,
 * gang corner talk, being walked into, a mugging victim, you looking hurt.
 */
import type { Bank } from '../types';
import { L } from './util';

export const MORE: Bank = {
  clerkThanks: [
    {
      lines: L(`
        Thanks very much.
        Cheers. See you again.
        Thank you. Take care.
        Lovely, thanks.
        Thanks. Have a nice day.
        That's you done. Thanks.
        Ta. Mind how you go.
        Thanks a lot.
        Brilliant, thank you.
        Thanks. Come back soon.
      `),
    },
    { when: { shop: 'store' }, lines: L(`
      Thanks. Do you want your receipt?
      Cheers. See you tomorrow, probably.
      Thanks. Mind the step on the way out.
      There you go. Thanks, love.
      Thank you. Enjoy.
    `) },
    { when: { shop: 'bank' }, lines: L(`
      That's all done for you.
      Thank you. Anything else today?
      All sorted. Have a good afternoon.
      Thanks. Your receipt's printing.
    `) },
    { when: { shop: 'gunstore' }, lines: L(`
      Thanks. Store it safe.
      Cheers. Come back if you need ammo.
      There you go. Read the manual. Nobody does.
      Thanks. Range is open weekends.
    `) },
    { when: { shop: 'dealership' }, lines: L(`
      Thank you! She's all yours.
      Pleasure doing business. Drive safe.
      Thanks. Full tank, on the house.
      Congratulations. Mind the kerb on the way out.
    `) },
    { when: { shop: 'boutique' }, lines: L(`
      Thank you. It really suits you.
      Lovely choice. Thanks.
      Thanks. Keep the receipt in case.
      Enjoy wearing it.
    `) },
    { when: { shop: 'tackle' }, lines: L(`
      Thanks. Hope they're biting.
      Cheers. Keep the worms cool.
      Good luck out there. Thanks.
      Thanks. Tell me what you catch.
    `) },
    { when: { shop: 'pawn' }, lines: L(`
      Thanks. No refunds, remember.
      Cheers. Good buy, that.
      Thanks. Come back tomorrow, new stuff.
      Done. Pleasure.
    `) },
    { when: { shop: 'fishmarket' }, lines: L(`
      Thanks. Bring me more like that.
      Cheers, mate. Good fish, that.
      Thanks. Scales are always open.
      Lovely. See you next catch.
    `) },
    { when: { shop: 'diner' }, lines: L(`
      Thanks, hon. Enjoy.
      There you go. Shout if you want more.
      Thanks. Mind, the plate's hot.
      Cheers. Come again.
    `) },
    { when: { shop: 'club' }, lines: L(`
      Thanks. Have a good night.
      There you go, mate.
      Enjoy. Don't leave it lying about.
    `) },
    { when: { shop: 'bodyshop' }, lines: L(`
      Thanks. She's looking good now.
      Cheers. Drive a bit gentler, eh.
      Done. Thanks, mate.
      All fixed. Thanks.
    `) },
    { when: { shop: 'hospital' }, lines: L(`
      Take it easy for a few days.
      All done. Look after yourself.
      Thanks. Come back if it gets worse.
    `) },
  ],

  brushOff: [
    {
      lines: L(`
        Not now, sorry.
        I've got to be somewhere.
        Not today.
        I'm alright, thanks.
        Sorry, no time.
        I'm on my way somewhere.
        Maybe another time.
        Sorry, I'm late.
        I don't really want to chat.
        I'd rather not.
        Busy. Sorry.
        Leave it, thanks.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Not now, young man. I'm off to the shops.
        No thank you, dear.
        I'm not stopping, sorry.
        I don't talk to strangers. My daughter told me not to.
        Sorry, love. My bus is coming.
        Not today, son.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Sorry, no.
        I've got a boyfriend. And somewhere to be.
        Um, no thanks.
        Sorry, I'm meeting my friends.
        No. Bye.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Nah, I'm good.
        Not now, man.
        Nah, bro.
        I'm busy, man.
      `),
    },
    {
      when: { age: 'adult' },
      lines: L(`
        Sorry, I've got the kids to get.
        I've got a meeting. Sorry.
        I'm on my lunch. Sorry.
      `),
    },
  ],

  patienceOut: [
    {
      lines: L(`
        Right, I'd better go.
        Anyway. See you.
        Okay. Bye then.
        I've got to get going.
        Right. Take care.
        I'll let you go.
        Anyway, I'm off.
        Nice talking to you.
        Right, that's me.
        I should get on.
        Better get going.
        See you around.
        Anyway. Have a good one.
        I'm going to head off now.
        That's enough chat for me.
        Got to dash.
        Bye now.
        Right, I'm off. Bye.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Well, I'll leave you to it, dear.
        Right, I'd better get back. The kettle won't boil itself.
        Lovely chatting. My programme's on soon.
        I must be off. Bye, love.
        Well, I've kept you long enough.
        Off I go, then. Slowly.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Okay, I've got to go. Bye!
        Anyway, my friend's waiting.
        Right, I'm going to be late. Bye.
        Okay. Nice talking. Bye.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Right, I'm off, man.
        Safe, bro. Later.
        Anyway, I'm out.
      `),
    },
  ],

  gangTalk: [
    {
      when: { crew: 'rust' },
      lines: L(`
        Quiet round here today.
        You looking for someone?
        Keep it moving.
        Yards are quiet. Like we like it.
        Docks are slow this week.
        Don't hang about.
        Nice and calm. Keep it that way.
      `),
    },
    {
      when: { crew: 'verde' },
      lines: L(`
        You need something?
        Flats are calm today.
        Keep walking, man.
        You know where you are, right?
        It's chill today. Don't change that.
        You're not from here.
        Yeah? Talk.
        Nice day on the block.
      `),
    },
  ],

  bumpedByYou: [
    {
      when: { age: 'old' },
      lines: L(`
        Oh! Careful, young man.
        Mind out. I nearly went over.
        Oh dear. You gave me a fright.
        Watch it, son. I'm not as steady as I was.
        Goodness. Slow down a bit.
        Ooh, my shopping.
        Steady! I'm eighty-two.
        You nearly had me on the floor.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Ow. Okay.
        Oh my god. Watch it.
        Seriously? Ow.
        Um, hello?
        Careful. My drink.
      `),
    },
  ],

  mugAfter: [
    {
      lines: L(`
        Help! He took my wallet!
        Thief!
        My wallet! He's got my wallet!
        He robbed me!
        Help! I've been mugged!
        That's all I had!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        He took my pension!
        Help! My purse!
        Somebody help! He robbed me!
        That was my shopping money!
      `),
    },
  ],

  youHurt: [
    {
      lines: L(`
        You're bleeding.
        You alright? You look hurt.
        That looks bad.
        You need a doctor.
        Should I call an ambulance?
        You're hurt, mate.
        Sit down a minute.
        Hospital's not far.
        That needs looking at.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh, you're hurt, dear. Sit down.
        Goodness, look at you.
        You want to get that seen to, son.
        Oh, love. What happened to you?
      `),
    },
  ],
};
