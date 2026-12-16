/** First words when you talk to someone: by time of day, weather, warmth and age. */
import type { LineSet } from '../types';
import { S } from './util';

export const GREET: LineSet[] = [
  S({ time: 'morning' }, `
    Morning. Too early for small talk, but go on.
    Oh, hey. Haven't had my coffee yet.
    Morning. You're up early.
    Hi. Sorry, I'm not properly awake yet.
    Good morning. Or it will be, after breakfast.
    Oh, morning. Didn't see you there.
    Hey. Early start for you too?
    Morning. The city's barely open yet.
    Hi there. Bit early for chatting, isn't it?
    Morning. You look like you've been up a while.
    Hello. Give me a second, my brain's still loading.
    Oh. Morning. You startled me.
    Morning! Lovely time of day, this.
    Hi. I'm only half here till nine.
    Morning. Have you eaten? I haven't eaten.
    Hello. Early bird, are you?
    Hey. You off to work too?
    Morning. Smell that bakery? Torture.
    Hi. Quick, I've got a bus to catch.
    Morning. Lovely and quiet before the traffic, isn't it?
  `),
  S({ time: 'day' }, `
    Hey there.
    Afternoon.
    Oh! Hi.
    What's up?
    Hello. Can I help you?
    Hi. Everything alright?
    Afternoon. Nice day for it.
    Hey. You look like you've got a question.
    Oh, hello. Do I know you?
    Hiya.
    Hello there. On your lunch break?
    Hey, how's it going?
    Yes? Hi.
    Afternoon. Busy out today, isn't it?
    Hi. Sorry, I'm in a bit of a rush. But go on.
    Hello, stranger.
    Hey. Lost, or just friendly?
    Good afternoon.
    Hi. I was miles away there.
    Oh, hey. Nice to see a face that's not staring at a phone.
  `),
  S({ time: 'evening' }, `
    Evening.
    Hey. Nice sunset, huh?
    Long day? Yeah, me too.
    Good evening.
    Evening. Heading home?
    Hi. That time of day already, huh?
    Hey. The lights are coming on.
    Evening. Off out somewhere?
    Hello. Finally done for the day.
    Hey there. Lovely evening, isn't it?
    Evening. I'm just walking off dinner.
    Hi. Ready for the weekend? Every evening I'm ready for the weekend.
    Evening. Bit chilly now the sun's gone.
    Oh, hello. Quick, before it gets dark.
    Hey. Look at the sky over the water.
    Evening. You look like you've earned a sit down.
    Hi. Everyone's going home and here we are.
    Evening, friend.
  `),
  S({ time: 'night' }, `
    Kinda late to be chatting with strangers.
    You're out late.
    Hey. Bit spooky out tonight.
    Hello? Oh, you made me jump.
    Late one, is it?
    Hi. Can't sleep either?
    Evening. Or morning. Whatever it is now.
    Bit late for a chat, isn't it?
    Hey. Everything alright? It's the middle of the night.
    Hello. Don't mind me, just heading home.
    Oh. Hi. Quiet out here at this hour.
    Night owl, are you?
    Hey. You're not going to rob me, are you? Kidding. Mostly.
    It's late, friend. What's up?
    Hi. Long night?
    Hello. The streets are all ours at this hour.
    Hey. I'm only out because the shop's open all night.
    Oh. Hello. You gave me a fright.
  `),
  S({ weather: 'rain' }, `
    Hey. Lovely weather for ducks, eh?
    Hi. Sorry, I'm dripping on you.
    Hello. Got an umbrella? No? Me neither.
    Oh, hi. Can we talk under the awning at least?
    Hey. I'm soaked right through.
    Hi there. Wet enough for you?
    Hello. My shoes are full of water, so be quick.
    Hey. Raining again, of course.
    Oh, hello. Mind the puddle.
    Hi. Don't mind me, I'm half drowned.
  `),
  S({ weather: 'fog' }, `
    Oh! Hi. Couldn't see you coming in this soup.
    Hello. Where did you come from? This fog, honestly.
    Hey. Can't see the end of the street today.
    Hi. You just appeared out of the grey.
    Hello there. Bit murky, isn't it?
    Oh, hey. Thought you were a lamppost for a second.
    Hi. Fog's thick today. Lost your way?
    Hello. Spooky out, with all this fog.
  `),
  S({ weather: 'clear', time: ['morning', 'day'] }, `
    Hey. Beautiful day, isn't it?
    Hi. You can see right across the bay today.
    Hello. Sun's out, people are smiling. It's a miracle.
    Hey there. Proper blue sky for once.
    Hi. Lovely out. Shame to be working.
    Hi. Gorgeous out, isn't it? Even the gulls look happy.
    Hello. Warm one today. Mind you don't burn.
    Hey. Sunshine and no fog. Somebody mark the calendar.
  `),
  S({ warmth: 'warm' }, `
    Well, hello! Nice to meet you.
    Hi! How's your day going?
    Oh, hello there. You look like a nice sort.
    Hey! Always happy to chat.
    Hi, love. What can I do for you?
    Oh hey, friend. What's new?
    Hello! You've got a friendly face.
    Hey there! Come on, tell me something good.
    Hi! I was hoping somebody would say hello today.
    Oh, a chat. Lovely. I've been on my own all day.
    Hello, you! Everything alright?
    Hiya! I'm not busy. Go on.
    Hey! Isn't this city something?
    Hello, hello. What's on your mind?
  `),
  S({ warmth: 'cold' }, `
    What?
    Yes?
    Do I know you?
    Make it quick.
    Can I help you?
    Hm?
    What do you want?
    Uh. Hi.
    I'm busy.
    Is this important?
    Right. Hello. What?
    I don't have any change.
  `),
  S({ age: 'old' }, `
    Hello, young man.
    Good day to you, son.
    Oh, hello, dear.
    Well now. Hello there.
    Afternoon, sonny. What can I do for you?
    Hello, young fella. Speak up, my ears aren't what they were.
    Ah, hello. Nobody stops to talk these days.
    Hello there. You look like my nephew. He never calls either.
    Good to see a young face that says hello.
    Hello, love. Mind your step, these pavements are a disgrace.
  `),
  S({ age: 'young' }, `
    Yo. What's up?
    Hey, man.
    Sup?
    Oh hey. You alright?
    Hiya. What's going on?
    Hey dude. Need something?
    Ayy, hey.
    Oh, hi. Are you talking to me?
    Hey. Nice jacket, by the way.
    Hey, what's good?
  `),
  S({ age: 'adult', time: ['day', 'evening'] }, `
    Hello. Sorry, I've got about two minutes.
    Hi. Just on my way to pick up the kids. Go on.
    Hey. Sorry, long day. What's up?
    Hello there. Need directions?
  `),
];
