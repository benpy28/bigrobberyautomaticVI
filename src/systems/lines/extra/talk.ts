/**
 * Extra everyday talk: strangers coming up to you (approachYou) and first words when you talk to
 * someone (greet), by time, weather, age and sex. Ordinary and a bit repetitive, like real people.
 */
import type { Bank } from '../types';
import { L } from './util';

export const TALK: Bank = {
  approachYou: [
    {
      lines: L(`
        Excuse me, what time is it?
        Sorry, got the time, mate?
        Excuse me, is this the right way to the station?
        Sorry, do you know where the nearest cash machine is?
        Excuse me, is there a toilet round here?
        Hi, sorry, do you live round here?
        Excuse me, which way's the bus stop?
        Sorry, have you got a light?
        You haven't got a spare cigarette, have you?
        Sorry, is this the bus for downtown?
        Do you know if there's a chemist near here?
        Excuse me, do you know a good place to eat?
        Sorry, have you got change for a five?
        Excuse me, is the post office still open?
        Sorry, is this street one way?
        Do you know what bus goes to the hospital?
        Sorry, could you watch my bag a second?
        Excuse me, do you know where I can get a cab?
        Sorry, do you know if the shop on the corner is open?
        Hi. You haven't seen a black cat round here, have you?
        Sorry, do you know where the library is?
        Excuse me, is it far to the beach?
        Sorry, can I borrow your phone? Mine's dead.
        Excuse me, can you take a picture of us?
        Sorry, do you know a cheap place for lunch?
        You haven't got a pen, have you?
        Hi. Sorry. Do you know any good barbers round here?
        Excuse me, is the market on today?
        Sorry, is there a car park near here?
        Excuse me, is this the way to the park?
        Sorry, have you seen a bus go past in the last ten minutes?
        Excuse me, do you know when the next bus is?
        Sorry, can you read that sign for me? I forgot my glasses.
        Excuse me, can you hold the door?
        Sorry, do you know where the dentist is? It's meant to be on this street.
        Excuse me, is the cable car running today?
        Sorry, which way is north? Phone's gone mad.
        Hi, sorry. Is there a laundrette round here?
        Excuse me, are you queuing?
        Sorry, any idea what all the sirens were about earlier?
        Hi. Sorry. Is this {district}? I think I got off at the wrong stop.
        Excuse me, do you know if the metro's running?
        Sorry, where's the nearest metro station?
        Excuse me, have you dropped this? Oh, no? Never mind.
        Sorry, can you tell me where the hardware shop is?
        Do you know if there's a bank on this street?
        Excuse me, is it always this busy round here?
        Sorry, have you got the time? My watch stopped.
        Hi, do you know where the swimming pool is?
        Excuse me, is the pier this way?
        Sorry to bother you. Have you got a minute?
        Excuse me, is this seat taken?
        Sorry, do you know a garage near here? My car's making a noise.
        Excuse me, I'm looking for number twelve. Any idea?
        Hi. Is there anywhere round here I can charge my phone?
        Sorry, can you break a twenty?
        Excuse me, are the shops open late tonight?
        Sorry, could you help me with this map?
        Do you know where I can get a decent coffee?
        Excuse me. Sorry. Do you know where the police station is?
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Excuse me, young man. What time is it, please?
        Could you help me across the road, dear?
        Sorry to bother you. Which bus goes to the hospital?
        Excuse me. Is this the right stop for the town centre?
        Could you read this for me? The print's so small.
        Young man, would you get that tin from the top shelf for me? Oh, we're outside. Never mind.
        Excuse me, do you know if the bank's open today?
        Could you tell me what day it is? I've lost track.
        Is there a bench round here? My legs are going.
        Excuse me, dear. Where's the post office gone? It used to be just here.
        Sorry, love. Do you know where the doctor's surgery is?
        Excuse me. Is the chemist still on the corner?
        Could you help me with this bag? Just to the bus stop.
        Do you know if it's going to rain? My knee says yes.
        Excuse me, son. Is it far to the station? I'm not quick anymore.
        Sorry, dear, could you press the button for the crossing? My hands are full.
        You haven't seen a little dog, have you? Brown, scruffy, answers to nothing.
        Excuse me. They've moved the bus stop again, haven't they?
        Young man, do you know how to work these phones?
        Excuse me, is there a toilet anywhere round here? It's urgent, I'm afraid.
        Pardon me. Which way is the market?
        Do you know a good butcher round here? Mine's retired.
        Sorry to stop you. Could you tell me the time? I left my watch by the sink.
        Excuse me, dear. Did I leave an umbrella on that bench?
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Excuse me, love. Could you help me with my trolley?
        Sorry, pet. Is the hairdresser still down that way?
        Hello, dear. You look like you know the area. Where's the bakery?
        Excuse me, sweetheart. I've lost my glasses. Are they on my head?
        Sorry, love. Could you do up this button? My fingers won't.
        Oh, hello. Could you tell me if the number nine has gone?
        Excuse me, dear. My grandson told me to meet him here. Have you seen a tall boy?
        Sorry, love. Is it far to walk to the church?
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Excuse me, son. Know where the bookies is?
        Got the time, lad?
        Sorry, pal. Is the hardware shop still open?
        Excuse me. Where can a man get a decent haircut round here?
        Here, son. Do you know if the football's on today?
        Excuse me. Do you know where they've moved the allotments?
        Got a light, son? Don't tell my wife.
        Sorry to trouble you. Which way's the bus depot?
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Hi, sorry. Do you know where the nearest bus stop is?
        Sorry, can you take a photo of me and my friend?
        Hi. Do you know if there's a cash machine near here?
        Sorry, have you got the time? My phone died.
        Hey, sorry. Is this the way to the station?
        Hi. Do you know any good places to eat round here?
        Sorry. Is it safe to walk that way at night?
        Excuse me, do you know where the clothes shop is? The one with the green door?
        Sorry, could you tell me if this is the right stop for the college?
        Hi, do you know where I can get a phone charger?
        Hey, sorry, does this bus go to the beach?
        Sorry, could you watch my stuff? I just need to run in there.
        Hi. Sorry. Are you waiting for someone too?
        Excuse me, do you know where the pharmacy is?
        Sorry, this is so random, but is there a toilet round here?
        Hi, sorry. Have you seen a girl in a yellow coat? My friend.
        Sorry, do you know if the cafe on the corner does food?
        Hi. Is the metro this way?
        Sorry, sorry. Do you know what time the shops shut?
        Hey. Is there a gym round here?
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Yo, got the time?
        Bro, where's the nearest shop?
        Yo, you know where the bus stop is?
        Alright mate, got a lighter?
        Yo, is the chicken place still open?
        Bro, which way's the station?
        Excuse me, man. You know anywhere that's hiring?
        Yo, you seen my mate? Tall, red hoodie?
        Bro, can I borrow your phone? I'll be quick.
        Alright, man. Know where the court is? The basketball one.
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Sorry, do you know where the school is? The primary one?
        Excuse me, have you seen a little girl in a pink coat?
        Sorry, is there a supermarket near here?
        Excuse me, do you know where I can park round here?
        Hi, sorry. Is this the way to the clinic?
        Sorry, do you know when the bank shuts?
        Excuse me, is the dry cleaner's still on this street?
        Sorry to bother you. Do you know the way to the town hall?
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        Sorry, mate. Know anywhere to park round here?
        Excuse me, pal. Which way's the high street?
        Alright, mate. You know a garage near here?
        Sorry, buddy. Is there a cash machine about?
        Excuse me. Do you know where the office blocks are? Number forty?
        Sorry, mate. Got change for the meter?
        Alright. Is this the way to the station, mate?
        Excuse me, pal. Know a decent pub round here?
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Sorry, do you know if any buses still run this late?
        Excuse me, where can I get a cab at this hour?
        Hi, sorry. Is anywhere still open for food?
        Sorry, which way's the station? I'm a bit lost.
        Got a light, mate?
        Excuse me, is this area safe at night?
        Sorry. You haven't seen a taxi go by, have you?
        Do you know if the night bus stops here?
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        Sorry, do you know where I can get breakfast?
        Excuse me, is the bus late or have I missed it?
        Morning. Is the bakery open yet?
        Sorry, do you know what time the bank opens?
        Excuse me, is this the queue for the bus?
        Morning. Do you know where the market sets up?
      `),
    },
    {
      when: { time: 'evening' },
      lines: L(`
        Sorry, do you know a good place for dinner?
        Excuse me, is the supermarket still open?
        Hi, sorry. Do you know if the late bus runs on this street?
        Excuse me, is there anywhere showing films round here?
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Sorry, is there anywhere dry round here?
        Excuse me, do you know where I can buy an umbrella?
        Do you know if the shop sells umbrellas?
        Sorry, is the bus shelter that way?
        Excuse me, is there a cafe near here? I need to get out of this rain.
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        Sorry, is the station this way? I can't see a thing.
        Excuse me, is this the main road? It all looks the same in this.
        Sorry, which way's the water? I've got turned round.
      `),
    },
    {
      when: { weather: 'clear', time: 'day' },
      lines: L(`
        Excuse me, is the beach far from here?
        Sorry, do you know where I can get an ice cream?
        Hi, is the park this way? Lovely day for it.
      `),
    },
    {
      when: { job: ['tourist'] },
      lines: L(`
        Excuse me, where is the old clock tower?
        Sorry, which way to the harbour, please?
        Excuse me, is this restaurant good?
        Sorry, how do I buy a metro ticket?
        Please, a photo? Just press here.
      `),
    },
    {
      when: { job: ['courier'] },
      lines: L(`
        Sorry, mate. Do you know which one's number eighteen?
        Excuse me, is there a back entrance to that building?
        Sorry, does a Mrs Hollis live round here?
      `),
    },
    {
      when: { job: ['student'] },
      lines: L(`
        Sorry, is the college this way?
        Hi, do you know if the library's still open?
        Sorry, is there anywhere with free wifi round here?
      `),
    },
    {
      when: { job: ['dogwalker'] },
      lines: L(`
        Sorry, have you seen a little dog run past? White one?
        Excuse me, is there a park near here? This one needs a run.
      `),
    },
    {
      when: { job: ['retiree'] },
      lines: L(`
        Excuse me. Do you know if the community centre's open today?
        Sorry, which way's the bowling green?
        Excuse me, is the library still on this road?
      `),
    },
  ],

  greet: [
    {
      lines: L(`
        Hey. What's up?
        Can I help?
        Yeah?
        Oh. Hello.
        Hi. Do I know you?
        Hello. Everything alright?
        Sorry, were you talking to me?
        Hi. Need something?
        How can I help?
        Hi. Sorry, I'm in a bit of a rush.
        Hello. You alright?
        What can I do for you?
        Oh, hey.
        Hi, yeah?
        Hello. Lovely to meet you.
        Hey. What's going on?
      `),
    },
    {
      when: { time: 'morning' },
      lines: L(`
        Good morning.
        Morning. Early one, isn't it?
        Morning. Not awake yet, sorry.
        Morning. I've not had my coffee.
        Hi. Bit early for chatting.
        Morning. Nice and fresh out.
        Oh, morning.
        Morning. Off to work?
        Morning. What can I do for you?
      `),
    },
    {
      when: { time: 'day' },
      lines: L(`
        Afternoon. Busy day?
        Hi. On my lunch.
        Afternoon. You alright?
        Hello. Nice day so far?
        Hey. Just on my break.
        Afternoon, mate.
      `),
    },
    {
      when: { time: 'evening' },
      lines: L(`
        Evening. Long day?
        Hi. Just heading home.
        Evening. Getting dark, isn't it.
        Hello. On your way home too?
        Hey. Finally finished work.
      `),
    },
    {
      when: { time: 'night' },
      lines: L(`
        Bit late, isn't it?
        Hi. It's late.
        Oh. Hello. You made me jump.
        Hey. Can't sleep either?
        Hello. Out late.
        Hi. I'm just going home.
        Night. I mean, hi.
        Evening. Or morning. Whatever it is.
        Hi. Careful out here at night.
        Hello? Oh, hi. It's dark.
      `),
    },
    {
      when: { weather: 'rain' },
      lines: L(`
        Hi. Horrible out, isn't it?
        Hello. Wet enough for you?
        Hi. Can we talk under here? It's pouring.
        Hey. Soaked, aren't you?
        Hi. Make it quick, I'm getting drenched.
        Hello. Lovely weather. Not.
        Hi. Haven't got an umbrella, have you?
        Hey. Miserable day.
      `),
    },
    {
      when: { weather: 'fog' },
      lines: L(`
        Oh, hi. Didn't see you in the fog.
        Hello. Can't see a thing today.
        Hi. Thick out, isn't it?
        Hey. You came out of nowhere.
        Hello. Murky one.
      `),
    },
    {
      when: { weather: 'clear', time: ['day', 'morning'] },
      lines: L(`
        Hi. Gorgeous day.
        Hello. Lovely out, isn't it?
        Hey. Finally some sun.
        Hi. Nice to see the sun for once.
        Hello. Beautiful morning.
      `),
    },
    {
      when: { weather: 'clear', time: ['evening', 'night'] },
      lines: L(`
        Hi. Nice night for it.
        Evening. Clear sky tonight.
        Hello. Bit chilly, but nice.
      `),
    },
    {
      when: { weather: 'rain', time: 'morning' },
      lines: L(`
        Morning. Wet start.
        Morning. Typical, isn't it. Rain.
        Morning. Soaked already.
      `),
    },
    {
      when: { weather: 'rain', time: 'night' },
      lines: L(`
        Hi. Cold and wet tonight.
        Hello. Rotten night to be out.
        Hey. You're out in this too?
      `),
    },
    {
      when: { weather: 'fog', time: ['morning', 'night'] },
      lines: L(`
        Hello. Spooky out, isn't it.
        Hi. Can barely see the street lights.
      `),
    },
    {
      when: { age: 'old' },
      lines: L(`
        Yes? Speak up, son.
        Hello. Don't get many people stopping to chat.
        Oh, hello. Are you from the council?
        Hello there. You look like my nephew.
        Yes, dear? What is it?
        Oh, a visitor. Hello.
        Hello. Sorry, my hearing's not good.
        Hello, son. Nice to see a young face.
        Hello. You're not selling anything, are you?
        Oh, hello. I was miles away.
        Yes? I'm listening.
      `),
    },
    {
      when: { age: 'old', sex: 'f' },
      lines: L(`
        Oh, hello, pet.
        Hello, sweetheart. What can I do for you?
        Oh, hello, dear. Lovely manners, stopping to say hello.
        Hello, darling. You look tired.
        Oh, hello. I was just off to the shops.
      `),
    },
    {
      when: { age: 'old', sex: 'm' },
      lines: L(`
        Hello, lad.
        Afternoon, young man.
        Hello there, chief.
        Yes, son? What's on your mind?
        Hello. Haven't seen you round here before.
      `),
    },
    {
      when: { age: 'young', sex: 'f' },
      lines: L(`
        Hey. Um, hi?
        Hi. Sorry, do I know you?
        Hi! Oh, sorry, thought you were someone else.
        Hi. Can I help?
        Um, hi. Yeah?
        Hi, sorry. I've got my headphones in.
      `),
    },
    {
      when: { age: 'young', sex: 'm' },
      lines: L(`
        Yeah, bro?
        Yo, what's good?
        Alright, bro.
      `),
    },
    {
      when: { age: 'adult', sex: 'f' },
      lines: L(`
        Hi. Can I help you?
        Hi. Sorry, I've only got a minute.
        Hello. Everything okay?
        Hi there. What's up?
      `),
    },
    {
      when: { age: 'adult', sex: 'm' },
      lines: L(`
        Hello, pal.
        How's it going, mate?
        Alright. What can I do for you?
        Hiya, buddy.
        Yes, mate?
      `),
    },
    {
      when: { warmth: 'warm' },
      lines: L(`
        Hello! How are you?
        Oh, hi! Nice to see a friendly face.
        Hey, how's your day going?
        Hello there! You alright?
        Hi! Lovely to meet you.
        Oh, hello. What a nice surprise.
      `),
    },
    {
      when: { warmth: 'cold' },
      lines: L(`
        Yes. What is it.
        Yeah, what.
      `),
    },
  ],
};
