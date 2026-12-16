/**
 * One side of a phone call, overheard. Only 'a' turns. All lines original to this game.
 */
import type { Exchange } from '../types';
import { solo } from './helpers';

export const PHONE: Exchange[] = [
  ...solo(undefined, [
    ["Hello? Hello? You're breaking up.", "I said I'm on the street. The street. Never mind, I'll call you back."],
    ["No, I'm not angry.", "I'm just saying you could have told me.", "Fine. Fine. Bye. No, I'm fine."],
    ["Yeah, I'm five minutes away.", "Okay, ten.", "Fine, I haven't left yet. Happy?"],
    ["Mum, I'm eating. I promise I'm eating.", "Vegetables count if they're on a pizza. They do."],
    ["So did you get them? The tickets?", "Both of them? Brilliant. I owe you one.", "No, I'm not paying you back today. Soon. Ish."],
    ["You'll never guess who I just saw.", "No. Older.", "No. Taller. Look, it doesn't matter, they've gone now."],
    ["I can't talk long, I'm on the street.", "Yes, the street has ears. No, I'm not being dramatic."],
    ["Is it the red wire or the blue wire?", "I'm fixing the lamp. What did you think I meant?", "Okay. Red. Thanks."],
    ["What do you mean the flat's flooded?", "How much water?", "Ankle deep? Move my records. My records first, then the cat."],
    ["I'm outside. Where are you?", "I'm by the lamppost.", "The tall one. Wave. I don't see you. Wave bigger."],
    ["Can you hear me now?", "How about now?", "Okay, I'm walking up the hill. It's better on the hill."],
    ["He said what?", "He did not.", "He did not say that. In front of your mother?"],
    ["Listen, I need you to cover for me tonight.", "Just say I was with you.", "Nothing illegal. I just don't want to go to Dave's thing."],
    ["Yes, I know I missed the appointment.", "Can I rebook?", "Next March? Is there nothing sooner? Okay. March it is."],
    ["Hi, it's me. Again.", "I left my umbrella at yours.", "The yellow one. Yes, it's ugly. It's mine."],
    ["The deal's off. I'm telling you, it's off.", "No, I don't care what he's offering.", "Tell him to call me himself if he wants to talk."],
    ["Did you water my plants?", "All of them?", "The one in the bathroom counts. It's a plant, it's just shy."],
    ["Happy birthday!", "I know, I'm late. I'm sorry. It's still your birthday for six more hours.", "I'll bring cake."],
    ["What do you mean we lost the contract?", "Who told them that?", "Okay. Calm down. I'm calm. I'm very calm."],
    ["No, I'm not seeing anyone.", "Who told you that?", "Mum, I'm putting the phone down now."],
    ["I'm at the shop. Do we need anything?", "Milk, bread, what else?", "Toilet roll. Got it. Anything that isn't boring?"],
    ["Oh no. No, no, no.", "Where did you leave it?", "The cable car? It's halfway up the hill by now."],
    ["You're on speaker, by the way.", "Say hi to everyone.", "Okay, they heard that. You should apologise."],
    ["The car's making the noise again.", "The clunk. Not the whine. The clunk.", "Should I keep driving? Okay. I'll walk."],
    ["Did the landlord call you too?", "Another raise? For what?", "We should start a group chat. Angry tenants."],
    ["I got the job!", "I start Monday.", "I have no idea what I'm doing. It's going to be great."],
    ["No, the other restaurant. With the lanterns.", "Not that one, the next one. With more lanterns."],
    ["Stop crying. It's going to be okay.", "He's not worth it.", "Get ice cream and I'll be there in an hour."],
    ["Who is this?", "How did you get this number?", "No, I don't want to talk about my car's warranty."],
    ["I swear I posted it.", "It's in the post. Probably.", "It might be in my bag. I'll check."],
    ["Grandma, you have to press the green button to answer.", "Yes, you've answered now. Hello, Grandma."],
    ["Can you bring my charger?", "Phone's on two percent. If I go quiet, that's why."],
    ["Yes, I'll be careful.", "There's been sirens all morning, I know.", "I'll stay off the avenue. Promise."],
    ["Where are you? We said eight.", "It's half past.", "You're still in the shower? Unbelievable."],
    ["I need the report by tonight.", "Tonight. Not tomorrow tonight. Tonight tonight."],
    ["Did the dog eat the chocolate?", "How much chocolate?", "The whole bar? Call the vet. I'm coming home."],
    ["Hey, are you watching the news?", "That's our street. That's literally our street.", "I'm not going home yet."],
    ["You sound weird. Are you eating?", "Finish chewing and call me back."],
    ["Don't sell the shares. Hold. Hold!", "I'm serious, don't panic sell.", "You sold them. You sold them, didn't you."],
    ["Yes, this is she.", "My results?", "Okay. Okay, that's good. That's very good. Thank you."],
    ["I'm on the bus. I'll call you back.", "I said I'll call you back.", "Everyone on the bus can hear you, Mum."],
    ["Bro, I'm telling you, it was this big.", "The fish. Yes, a fish. It got away.", "You don't believe me. Fine."],
  ]),
  ...solo({ job: ['founder', 'tech'] }, [
    ["Let's circle back on that.", "No, I hear you. I really hear you.", "Let's take it offline. We are offline. Let's take it further offline."],
    ["We need to pivot.", "To what? I don't know. Something with more money in it."],
  ]),
  ...solo({ job: ['realtor', 'lawyer', 'banker'] }, [
    ["They'll take the asking price if we close by Friday.", "Tell them it's a gift. It's not. But tell them."],
    ["Don't say anything to anyone.", "I mean anyone. Not your wife, not your dog. Nobody."],
  ]),
  ...solo({ job: 'conspiracy' }, [
    ["They're listening. I'm sure of it.", "Say the word banana if you can hear a click.", "There it was. Banana. I heard it too."],
  ]),
  ...solo({ age: 'old' }, [
    ["Hello? Is that the doctor's?", "No? Who is this then?", "Oh, hello dear. Wrong number but nice to hear you."],
    ["Speak up, I'm outside.", "I said speak up!", "There's a seagull. Hold on. Shoo. Go on."],
  ]),
];
