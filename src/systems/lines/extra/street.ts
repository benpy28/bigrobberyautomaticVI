/**
 * Extra street lines: people walking into you, remarks in passing, near misses, horns, rain.
 * Plain and everyday on purpose: most people just say something short.
 */
import type { Bank } from '../types';
import { L } from './util';

export const STREET: Bank = {
  bumpIntoYou: [
    {
      lines: L(`
        Oh, sorry.
        Sorry, mate.
        Sorry about that.
        Excuse me.
        Oops. Sorry.
        My fault.
        Sorry, didn't see you.
        Sorry, wasn't looking.
        Oh. Pardon me.
        Whoops.
        Sorry, sorry.
        Sorry, I was miles away.
        Ah, sorry, my bad.
        Sorry. Long day.
        Oh, didn't see you there.
        Excuse me, sorry.
        Sorry, you alright?
        Oh god, sorry.
        Sorry, I was reading.
        Sorry, I was looking at my phone.
        Sorry, it's these shoes.
        Sorry, in a bit of a rush.
        Sorry, running late.
        Oh. Sorry. Hi.
        Pardon.
        Sorry, after you.
        Sorry. Tight squeeze.
        Sorry, I tripped.
        That was me, sorry.
        Sorry, I was watching the street.
        Oof. Sorry about that.
        Sorry, you okay?
        Sorry, was trying to get past.
        Sorry, I'll go round.
        Oh, hello. Sorry.
        Sorry. Not with it today.
        Sorry, my bag swung.
        Sorry, it's busy today.
        My mistake. Sorry.
        Sorry, I was looking for a number on the door.
        Sorry. Nobody looks where they're going, do they.
        Ah. Sorry, friend.
        Sorry. I didn't spill anything on you, did I?
        Sorry, I was trying to dodge a pigeon.
        Hey, watch it. Oh. Sorry, my fault.
        Sorry. Bit clumsy today.
        Sorry, didn't hurt you, did I?
        Whoa. Sorry, I wasn't paying attention.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Hey. Watch it.
        Move, will you.
        You're in the way.
        Mind out.
        Come on, shift.
        You just gonna stand there?
        Ugh. People.
        Get out of the middle, man.
        Seriously. Move.
        Nice spot to stand.
        Out the way.
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        Oh, sorry. Entirely my fault.
        Sorry about that. You alright there?
        Oh dear. Sorry.
        So sorry. Please, go ahead.
        My apologies.
        Sorry. I should look where I'm going.
        Oh, excuse me. Didn't mean to.
        Sorry, sorry. Have a good one.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh. Sorry, dear.
        Excuse me, young man.
        Sorry. My eyes aren't what they were.
        Oh, pardon me. I'm a bit slow these days.
        Sorry, love. Didn't see you.
        Oh my. Sorry about that.
        Sorry, son. My hip doesn't steer well.
        Steady. Sorry. Getting old.
        Oh, I do apologise.
        Excuse me. I'm all over the place today.
        Sorry, I left my glasses at home.
        Pardon me, young man. Thank you for not knocking me over.
        Sorry. My stick caught.
        Oh, goodness. Sorry.
        Sorry, dear. I was looking at the shop windows.
        Watch out for us old ones, eh. Sorry.
        Sorry. I thought you were a lamppost. Not really. Sorry.
        Excuse me. They make these pavements narrower every year.
        Oh, sorry, sorry. No harm done.
        Sorry, son. Off to the chemist.
        You'll have to excuse me. I'm in no state to be rushing.
        Oh. Mind my shopping. Sorry.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh, sorry, love. You alright?
        Sorry, pet. I wasn't looking.
        Oh, I'm sorry, dear. My trolley has a mind of its own.
        Goodness, sorry. I was miles away.
        Sorry, sweetheart.
        Oh dear, sorry. My handbag's ever so heavy.
        Sorry. I was counting my change.
        Sorry, love. Did I step on your toe?
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Sorry, pal. Didn't see you.
        Steady on. Sorry.
        Sorry, son. My fault entirely.
        Pardon me. Off in my own world.
        Sorry about that, lad.
        Whoops. Sorry, chief.
        Sorry. I was reading the paper.
        Bless me. Sorry.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Oh my god, sorry.
        Sorry! I'm so sorry.
        Oh, sorry. I was texting.
        Sorry, sorry. My bad.
        Oh, oops. Sorry.
        Sorry, I wasn't looking at all.
        Oh no, sorry. You okay?
        Sorry! In a rush.
        Sorry, I literally didn't see you.
        Oh. Hi. Sorry.
        Sorry. My headphones were in.
        Sorry, I was looking for my friend.
        Oh, sorry. That was so awkward.
        Sorry. I'm such a klutz.
        Sorry, I'm late for a lecture.
        Sorry, I'm so tired today.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        My bad, man.
        Sorry, bro.
        Oh, sorry, dude.
        My bad. Didn't see you.
        Ah, sorry, man. You good?
        Sorry. Headphones.
        My fault, my fault.
        Sorry, man. Busy out here.
        Sorry, mate. In a rush.
        Oops. Sorry, man.
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Oh, sorry. I wasn't looking.
        Sorry. I've got my hands full.
        Sorry, I'm late for a meeting.
        Oh, sorry. I was looking for my keys.
        Sorry. Kids on the brain.
        Sorry. It's been one of those days.
        Excuse me, sorry. Coming through.
        Oh, sorry, I was on the phone.
        Sorry about that. I need more coffee.
        Sorry. Wasn't with it.
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        Sorry, pal.
        Sorry, mate. My fault.
        Sorry, chief.
        Sorry about that, buddy.
        Sorry. Got a lot on.
        Sorry, didn't see you there, mate.
        Sorry. Meeting in five.
        My mistake, pal.
        Excuse me, sorry. Late for the bus.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Sorry. Couldn't see you under my hood.
        Sorry, the umbrella. Didn't get you in the eye, did I?
        Sorry, running for cover.
        Sorry. Trying to get out of this rain.
        Sorry, I was dodging a puddle.
        Sorry. This umbrella's useless.
        Sorry. Slippery out here.
        Sorry, I can't see a thing in this.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Sorry. Bit dark.
        Oh, sorry. Didn't see you in the dark.
        Sorry. Long night.
        Sorry. I've had a couple.
        Whoa. Sorry, it's late.
        Sorry. Heading home.
        Sorry, mate. Just off a shift.
        Sorry, I'm half asleep.
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        Sorry. Not awake yet.
        Sorry. No coffee yet.
        Sorry, I'm late for work.
        Sorry, morning rush.
        Sorry. Running for the bus.
        Sorry. Early start.
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        Sorry. Can't see a thing in this fog.
        Oh, sorry. You came out of nowhere.
        Sorry. Fog's thick today.
        Sorry. Thought you were a post box.
      `),
    },
    {
      when: { job: ['jogger', 'courier'] },
      lines: L(`
        Sorry! Can't stop!
        Sorry, mate, keep going.
        Sorry, coming through!
        Sorry, sorry, sorry.
        On your left. Too late. Sorry.
      `),
    },
    {
      when: { job: ['tourist'] },
      lines: L(`
        Sorry. I was taking a photo.
        Sorry, sorry. Which way is the water?
        Excuse me, sorry. So many people.
      `),
    },
    {
      when: { job: ['office', 'banker', 'lawyer', 'accountant'] },
      lines: L(`
        Sorry. Call. Sorry.
        Sorry, I'm on the phone.
        Excuse me. Late.
        Sorry. Running between meetings.
        Sorry. Emails.
      `),
    },
    {
      when: { job: ['parent'] },
      lines: L(`
        Sorry. The buggy's got a mind of its own.
        Sorry. Chasing this one.
        Sorry, I've got a toddler on the loose.
        Sorry, my hands are full of shopping.
      `),
    },
  ],

  passerbyRemark: [
    {
      lines: L(`
        Hey.
        How's it going?
        Alright, mate.
        You good?
        Nice day for it.
        Busy today, isn't it.
        Hello there.
        Hi.
        Mind how you go.
        Take it easy.
        Alright, pal.
        See you.
        Not bad out, is it.
        Ey up.
        Hey, how you doing?
        Have a good one.
        Lovely.
        Hiya, you alright?
        Nice one.
        Busy out.
        Bit of a walk, this.
        You look like you know where you're going.
        Crazy traffic today.
        Same again tomorrow.
        Long way to the bus.
        Oh, hi. Thought you were someone else.
        Sorry, thought I knew you.
        You lost, mate?
        Heading to the shops?
        Watch the kerb.
        Here we go again.
        Not much going on today.
        Another day.
        Nice shoes.
        Don't work too hard.
        Ha. Nice.
        You alright there?
        All good?
        Mind the puddle.
        Keep smiling.
        Quiet one today.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Good day to you.
        Morning, young man.
        Lovely day for a walk.
        Hello, son.
        Mind the steps.
        Nice to see a smile.
        They don't make them like you anymore.
        In my day we said hello to everyone.
        Don't rush, it's not going anywhere.
        Afternoon, lad.
        Keep warm.
        Busy busy, you young ones.
        Ooh, my knees today.
        Hello, dear.
        Good to see some manners.
        You young people walk so fast.
        Look at the state of this pavement.
        God bless.
        You want to slow down, son. Life's long.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Hello, love.
        Ooh, you look smart.
        Mind how you go, pet.
        Hello, dear. Lovely jacket.
        You look like my grandson. Handsome lad.
        Have you eaten? You look thin.
        Morning, sweetheart.
        Don't forget your mum's birthday.
        Get yourself a warm drink, love.
        You're looking well.
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Alright, son.
        Afternoon, chief.
        You'll do.
        Not a bad day, eh.
        Morning, young fella.
        Keep your chin up.
        Stand up straight, you'll thank me.
        Mind yourself, lad.
        I used to have a jacket like that.
        Nothing on the telly tonight. Again.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Cute jacket.
        Hey. Nice shoes.
        Okay, nice.
        Hi. Sorry. Thought you were my cousin.
        Love that colour on you.
        Ha, hi.
        You look like you're on a mission.
        Okay, someone's having a good day.
        Hey, is the bus stop that way?
        Oh, nice. Where'd you get that?
        Hi, sorry, can I just squeeze past?
        Hey. Love the vibe.
        Okay, okay. I see you.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Yo.
        Alright, man.
        What's good.
        Nice, man.
        Easy, bro.
        Alright, boss.
        Respect.
        Safe, man.
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Hello.
        Hi there.
        Lovely day.
        Hi. Excuse me.
        Ooh, nice coat.
        Busy one today.
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        How's it going, pal.
        Afternoon, buddy.
        Alright, chief.
        Not a bad one.
        Hiya, mate.
        Good stuff.
        How do.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Night.
        Get home safe, mate.
        Late one.
        Cold out tonight.
        Long night, eh.
        Mind yourself out here.
        You heading home too?
        Night, pal.
        Watch yourself, it's dark down there.
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        Morning, mate.
        Early one.
        Bit chilly this morning.
        Coffee time.
        Off to work, are we.
        Too early for this.
        Morning, all.
      `),
    },
    {
      when: { time: 'evening' },
      lines: L(`
        Home time.
        Evening, mate.
        Getting dark already.
        Nice evening for it.
        Long day, eh.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Wet one.
        Lovely weather.
        Ugh, this rain.
        Get under cover, mate.
        Soaked, aren't we.
        Pouring, isn't it.
        No umbrella either?
        Grim out.
        Rain's not stopping.
        Wet enough for you?
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        Can't see a thing today.
        Thick out, isn't it.
        Murky.
        Foggy one.
        Mind yourself in this.
      `),
    },
    {
      when: { weather: 'clear', time: 'day' },
      lines: L(`
        Lovely out.
        Sun's out.
        Nice to see the sun.
        Warm one today.
        Proper nice day.
      `),
    },
  ],

  nearMissCar: [
    {
      lines: L(`
        Whoa!
        Jesus!
        What the hell!
        Oi!
        Hey, careful!
        Christ!
        Are you mad?
        You nearly hit me!
        That was close.
        Bloody hell!
        Use your eyes!
        Hey, there's people here!
        Slow it down!
        Unbelievable.
        You almost killed me!
        Wow. Wow.
        Easy!
        That was too close!
        Where'd you learn to drive?
        Who gave you a licence?
        Hey! Pedestrian!
        Brakes! Use them!
        Oh my god.
        Did you not see me?
        Woah, woah, woah.
        You're gonna kill someone!
        My heart. Oh my heart.
        Not cool, man!
        Hey! Slow down, it's a street!
        Phew. Okay.
        That's a footpath!
        Lunatic!
        Hey, careful with that thing!
        Moron!
        Christ alive!
        Nearly had me!
        Slow down, there's kids round here!
        Missed me by an inch!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Good lord!
        Slow down, you hooligan!
        You'll kill someone one day!
        I'll write to the council about you!
        Heavens above!
        My heart can't take that!
        Young people and their cars!
        I'll have your number plate!
        Disgraceful!
        I nearly dropped my shopping!
        Have you no sense?
        In my day you'd lose your licence for that!
        Oh, my nerves.
        Reckless!
        Oh my word.
        You ought to be ashamed!
        I'm eighty years old!
        Slow down, I can't jump like I used to!
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh! Oh, goodness me!
        You nearly had me over!
        Oh, my poor heart.
        Shame on you!
        Wait till I tell my son about you!
        Oh! My hat!
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Steady on, you lunatic!
        Oi! I fought for this country!
        Slow down, you clown!
        Where's the fire, sunshine?
        Daft beggar!
        You'll be in a ditch soon enough!
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Oh my god! Are you serious?
        Literally almost died.
        Are you kidding me?
        Oh my god, slow down!
        Okay, rude!
        Did you even look?
        Seriously, what the hell!
        I'm shaking. Thanks for that.
        Oh my god, my phone. I nearly dropped my phone.
        Hey! Watch it, idiot!
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Yo! Chill!
        Bro! What the hell!
        Yo, you blind?
        Bro nearly got me!
        Calm down, man!
        Dude!
        Yo, slow down!
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Come back here and say that!
        I'll smash your mirror off!
        Stop the car! Stop the car, coward!
        Yeah, keep driving! Keep driving!
        I've got your plate, pal!
        Get out and try that!
        You want a fight? Come on!
        I'll have you!
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        Goodness. That was close.
        Okay. Okay. I'm fine.
        Bit fast there, friend.
        Oh. Wow. Alright then.
        Please slow down.
        Careful, please.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Lights! Put your lights on!
        Slow down, it's dark!
        Drunk, are you?
        Nearly ran me over in the dark!
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        You soaked me!
        Thanks for the splash, idiot!
        Slow down in the wet!
        Great, now I'm wet and nearly dead.
        Puddle! You drove right through it!
      `),
    },
    {
      when: { job: ['parent'] },
      lines: L(`
        I've got a child here!
        Slow down! Kids!
        You nearly hit the pram!
        There's a school round the corner!
      `),
    },
    {
      when: { job: ['jogger', 'courier', 'skater'] },
      lines: L(`
        Whoa! Nearly clipped me!
        Watch the lane, man!
        I had the right of way!
        Jeez! Okay, okay!
      `),
    },
  ],

  honkedAt: [
    {
      lines: L(`
        Alright! Alright!
        I'm going, I'm going.
        Yeah, yeah.
        Okay, okay.
        Relax.
        No need for that.
        Yes, I heard you.
        Calm down.
        Hold your horses.
        I'm moving!
        Patience!
        Jeez.
        Fine!
        Easy on the horn.
        Yeah, I see you.
        Two seconds!
        Okay, I'm out the way.
        Honk all you like.
        I'm walking as fast as I can.
        You trying to wake the whole street?
        Wow. Thanks.
        Lovely. Really lovely.
        You'll wear it out.
        Go round, then!
        Yeah, alright.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        I'm going as fast as I can!
        There's no need for that racket!
        I heard you the first time!
        Young people. No patience.
        Oh, give over.
        Manners cost nothing!
        Toot at me again and see what happens.
        I'm eighty-one, son. This is fast.
        I'm moving, dear. Hold on.
        Oh, you made me jump!
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Oh my god, okay!
        Yeah, I'm moving!
        Literally going.
        Okay, I heard you.
        Chill, I'm going!
        You made me jump!
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Bro, relax.
        What's the rush, bro?
        I see you, I see you.
        Yeah, yeah, bro.
      `),
    },
    {
      when: { temper: 'hot' },
      lines: L(`
        Honk again, I dare you.
        Get out and say it!
        You honking at me?
        Do that again.
        Shove your horn.
        I'll stand here all day now.
      `),
    },
    {
      when: { temper: 'calm' },
      lines: L(`
        Sorry, I'll get out of the way.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        It's raining, I'm going!
        Don't splash me!
        I'm getting soaked here!
        Can't hear you over the rain. Oh, I can.
      `),
    },
  ],

  driverHonk: [
    {
      lines: L(`
        Hello? Move!
        Any time now!
        Out of the road, please!
        Come on, mate!
        Shift!
        It's a road, not a park!
        Get on the pavement!
        Come on, come on!
        I'm late as it is!
        Today, please!
        Hey! You're in the road!
        Pavement's right there!
        I'm trying to get by!
        Come on! I've got to get through!
        Off the road!
        Look up!
        Hey, wake up!
        Excuse me, mate!
        Thank you! Finally!
        Are you lost?
        Do I have to get out?
        I can wait. I can't, actually!
        Move, please!
        This isn't a crossing!
        Hey! Cars!
        Oi! Move!
        Not in the middle of the road!
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Would you mind moving, please?
        Off the road, young man!
        Honestly. People today.
        I haven't got all day, you know.
        Please, the pavement!
        Get out of the road before you get hurt!
        Shoo! Go on!
      `),
    },
    {
      when: { age: 'young' },
      lines: L(`
        Move, man!
        Come on, bro!
        Yo! Road!
        Can you not?
        Hello? Car?
      `),
    },
    {
      when: { sex: 'f', age: ['young', 'adult'] },
      lines: L(`
        Excuse me! Road!
        Oh, for god's sake.
        Hello! I need to get through!
        I'm going to be so late.
      `),
    },
    {
      when: { time: 'evening' },
      lines: L(`
        I just want to go home!
        Long day, mate! Move!
        Come on, the kids are waiting!
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        I can barely see you! Move!
        Get out of the road, it's foggy!
        You'll get hit in this fog!
      `),
    },
    {
      when: { job: ['cabbie'] },
      lines: L(`
        I've got a fare in the back! Move!
        Meter's running, pal!
        Come on, I'm working here!
      `),
    },
    {
      when: { job: ['courier', 'plumber', 'electrician', 'construction'] },
      lines: L(`
        I've got a delivery! Move it!
        I'm on the clock, mate!
        Come on, I'm working!
      `),
    },
  ],

  rainComplain: [
    {
      lines: L(`
        Great. Rain.
        Of course it's raining.
        Soaked.
        I'm drenched.
        Should have brought a coat.
        Every day this week.
        It's coming down now.
        My socks are wet.
        Here we go.
        Wet again.
        Ugh, my hair.
        Never stops, does it.
        I just washed my car.
        Rain, rain, rain.
        Freezing.
        Great timing.
        Can't feel my hands.
        Look at it.
        Wet through.
        I knew it.
        Nice. Very nice.
        It's in my shoes.
        Splashing everywhere.
        Bucketing down.
        Miserable.
        Just my luck.
        It's sideways now.
        Wet, wet, wet.
        I give up.
        Everyone's driving through the puddles.
        Of course I left the umbrella at home.
        I'll be wet all day now.
        Hurry up and stop.
        My phone's getting wet.
        This coat is useless.
        Every single time.
        Puddles everywhere.
        Can't see a thing.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Oh, my joints.
        My knees knew this was coming.
        Never rained like this when I was young.
        I'll catch a chill.
        Oh, I've no hood.
        My hip's been telling me all morning.
        Wet as a fish.
        At my age, the rain goes straight to the bones.
        Oh dear. I'll have to sit down somewhere.
        I hung the washing out this morning.
        They said sunny on the radio.
        The drains never cope round here.
        Oh, my good shoes.
        I'll be stiff tomorrow.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh, my hair. I've just had it set.
        My rain hat's in the other bag.
        Oh, look at me. Like a drowned cat.
        My washing. Oh, my washing.
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Wet enough for you, eh.
        Proper rain, this.
        Good for the gardens, I suppose.
        My cap's soaked through.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Oh my god, my hair.
        My makeup's running.
        These are suede. Were suede.
        I literally just got ready.
        Why is it always raining.
        My phone's at ten percent and I'm soaked.
        Ugh, I hate this.
        I'm wearing canvas shoes. Of course I am.
        Today of all days.
        Okay, I'm actually crying now. No, it's rain.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Bro, this rain.
        Man, I'm soaked.
        My trainers. Nah.
        Why is it always raining here, man.
        Fresh kicks as well. Great.
      `),
    },
    {
      when: { age: 'adult' },
      lines: L(`
        And I've got a meeting in an hour.
        School run in this. Brilliant.
        The car park's miles away.
        I'll be dripping all afternoon.
        My laptop bag. Please don't leak.
        Traffic will be a nightmare now.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Rain at this hour. Great.
        No cabs anywhere when it rains.
        Cold and wet. Lovely night.
        Bus will be late in this.
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        What a start to the day.
        Soaked before nine.
        I'll be wet at my desk all day.
      `),
    },
    {
      when: { job: ['courier', 'construction', 'gardener', 'dogwalker'] },
      lines: L(`
        Out in this all day. Fantastic.
        Can't work in this.
        No shelter on my job.
        Eight hours of this. Wonderful.
      `),
    },
    {
      when: { job: ['tourist'] },
      lines: L(`
        They said it was sunny here.
        Holiday ruined.
        We should have gone somewhere hot.
      `),
    },
    {
      when: { district: ['westgate', 'canals'] },
      lines: L(`
        Rains every day round here.
        The canal's going to come up over the side.
        These cobbles are like ice when wet.
      `),
    },
  ],
};
