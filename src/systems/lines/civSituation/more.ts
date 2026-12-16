/**
 * More sets for keys the themed files already open, mostly by job and age, so the
 * busy situations rarely repeat. Merged into the bank by concatenation.
 */
import type { Bank } from '../types';

export const MORE: Bank = {
  mugHandOver: [
    {
      when: { job: ['tourist', 'student'] },
      lines: [
        "Here. The cash is in two currencies. Sorry. Take both.",
        "My student card's in there. It's useless to you. The rest, take.",
      ],
    },
    {
      when: { job: ['retiree'] },
      lines: [
        "There. Forty years of work and it comes to a wallet in an alley.",
        "Take it. My bus pass is in there, but I suppose I'll walk.",
      ],
    },
    {
      when: { job: ['influencer', 'gamer', 'tech'] },
      lines: [
        "Here. The phone's locked anyway. I mean, take it. It's fine.",
        "Take it. I'll never find all my passwords again, but take it.",
      ],
    },
    {
      when: { time: 'night' },
      lines: [
        "Here. Should have taken a taxi. Should have taken a taxi.",
        "Take it. I knew I shouldn't walk this way at night.",
        "There. It's late, I'm tired, I'm robbed. Perfect.",
      ],
    },
  ],

  hurtOther: [
    {
      lines: [
        "Hey. Hey, you. Please. I can't get up.",
        "Somebody ran into me. I think they had a knife. Please help.",
        "I'm not drunk. I'm hurt. Please believe me.",
        "Are you a doctor? Do you know anything about this?",
        "Please, can you just call someone for me?",
        "Everything went black for a second. Where am I?",
        "I can't move my fingers. Is that bad? Tell me that's not bad.",
        "Please. My wallet's in my coat. My ID. They'll need my ID.",
      ],
    },
    {
      when: { job: ['teacher', 'office', 'accountant'] },
      lines: [
        "I was walking back from work. Just walking. Please, call somebody.",
        "I've never been hurt like this. I don't know what you're supposed to do.",
      ],
    },
    {
      when: { job: ['jogger', 'skater', 'courier'] },
      lines: [
        "I came off. Somebody knocked me off. Please, my wrist.",
        "Can you help me to the kerb? I can't put weight on it.",
      ],
    },
  ],

  witnessCall: [
    {
      lines: [
        "He's a man, maybe thirty, short dark hair. He went into an alley.",
        "There was a guy robbing a shop. Gun out. In {district}.",
        "No, I don't think he's local. He looked lost, then he started shooting.",
        "He's got blood on his sleeve. I don't think it's his.",
        "I'm in my car with the doors locked. He's on foot. Please come.",
        "He punched a man to the ground and kept kicking. Please send someone.",
        "Yes. A man. Thirty, thirty five. Ordinary looking. That's what scared me.",
        "He took a woman's car. Pulled her right out. She's okay. Sort of.",
        "I can describe the car he took. Dark, four doors. He went that way.",
        "He shot at the police. He actually shot at the police.",
        "Somebody's lying in the street. He was standing over them. Now he's gone.",
        "I don't know his name. Why would I know his name?",
        "He's walking. Just walking, like nothing happened. Please hurry.",
        "No, I don't want to go out and look. I saw enough.",
        "There's a body behind the shops. I think he's been shot.",
        "I'm calling from the bus shelter. He went right past it.",
        "Yes, he looked at the camera. There's a camera on the corner.",
        "His jacket was dark. Grey or black. I'm sorry. It all happened so fast.",
        "Please tell them to be careful. He's not scared of anything.",
        "He robbed the till and ran out. The clerk's okay. Very shaken.",
      ],
    },
    {
      when: { job: ['cabbie', 'courier'] },
      lines: [
        "Dispatch, no, police, sorry. I just watched a man jack a car in {district}.",
        "I followed him a block in the cab. He's heading for the avenue. I've stopped now.",
      ],
    },
  ],

  witnessCallHeard: [
    {
      lines: [
        "I'm hiding in my kitchen. There were shots. A lot of them.",
        "Something went off outside. Big boom. Then car alarms everywhere.",
        "I can't tell you who. I can tell you where. {district}, by the corner.",
        "Gunfire. I'm sure. And someone screaming after it.",
        "I'm on the third floor. It came from the street below. Five or six shots.",
        "I heard a shotgun. Big boom, then another. Please send someone.",
        "Quick bangs, like a machine gun. I'm not joking. Please come.",
        "There was a bang and the whole house shook. Is it a gas main?",
        "Shots. Then tyres squealing. Then nothing.",
        "I'm in the laundromat. Everyone's on the floor. There were shots outside.",
        "It sounded close. Really close. Like the end of my street.",
        "No, I didn't look out. I'm not looking out. Just send someone.",
        "My neighbour heard it too. We both think it was shooting.",
        "Two shots, then a long gap, then one more. That's what scared me.",
        "There was an explosion near the water. Big orange flash.",
        "I heard a crash and then shooting. Maybe a car crash? Then shooting.",
      ],
    },
  ],

  flee: [
    {
      lines: [
        "Get in the shop! Lock the door!",
        "Leave the car! Just run!",
        "Is he behind me? Don't look! Run!",
        "Keep low! Run low!",
        "I lost my shoe! Keep going!",
        "To the station! Head for the station!",
      ],
    },
    {
      when: { job: ['construction', 'security'] },
      lines: [
        "Everyone this way! Behind the wall! Move!",
        "Get behind the van! Go!",
      ],
    },
    {
      when: { job: ['busker', 'musician'] },
      lines: [
        "Leave the guitar! No! Grab the guitar! Run!",
        "Forget the hat! Forget the money! Run!",
      ],
    },
  ],

  cower: [
    {
      lines: [
        "If I don't move, he won't notice me.",
        "Behind the car. Stay behind the car.",
        "Please let the police come. Please let them come now.",
        "I'm just a pile of coats. I'm just a pile of coats.",
        "Hold my hand. Whoever you are, hold my hand.",
        "My phone's buzzing. Please stop buzzing.",
        "He's right there. Don't breathe.",
        "When it's quiet, we run. Not yet. Not yet.",
        "I promised I'd call my sister tonight. Please let me call her.",
        "Please don't let him see me shaking.",
      ],
    },
    {
      when: { job: ['teacher'] },
      lines: [
        "Everybody down, heads down, nobody talk. Like the drill.",
        "We practise this every term. I never thought I'd need it.",
      ],
    },
    {
      when: { job: ['tech', 'office', 'accountant'] },
      lines: [
        "Under the desk. Under the desk. Stay under the desk.",
        "I sent an email. Why did I send an email? Who reads email?",
      ],
    },
  ],

  bumpedByYou: [
    {
      lines: [
        "Hey, I'm walking here.",
        "You knocked my phone out of my hand. Thanks.",
        "Oops. Wait, that was all you.",
        "Steady on.",
        "Ever heard of the left side?",
        "I felt that in my ribs, mate.",
        "You okay? You walk like you're being chased.",
        "There's a whole sidewalk, you know.",
      ],
    },
  ],

  nearMissCar: [
    {
      lines: [
        "Hey! I've got the green man!",
        "Mirrors! You've got mirrors!",
        "My bag! You clipped my bag!",
        "I jumped! I actually had to jump!",
        "You nearly turned me into a hood ornament!",
        "Oi! That's a pedestrian zone!",
        "Do you see the white lines? They mean stop!",
        "You blew straight through! I was halfway across!",
        "Indicate next time, you menace!",
        "I'm still shaking! Thanks a lot!",
      ],
    },
    {
      when: { job: ['cabbie', 'courier'] },
      lines: [
        "And they say cabbies drive badly!",
        "I drive for a living and I'd never do that!",
      ],
    },
    {
      when: { job: ['nurse', 'doctor', 'paramedic_offduty'] },
      lines: [
        "I see what that does to people every week! Slow down!",
        "You'll end up on my ward driving like that! Or put someone there!",
      ],
    },
  ],

  carjackComply: [
    {
      lines: [
        "Wait, wait, the handbrake. Okay. Now it's yours.",
        "I'm out. Don't shoot. I've got nothing in the boot.",
        "Okay. Don't hurt me. It pulls to the right a bit.",
        "Take it, take it. The radio's broken, sorry.",
        "Fine. I'm sliding out. Look, sliding out.",
        "My coat! Never mind my coat! Go!",
        "Please, my glasses are on the dash. Okay, keep them.",
        "I'm out. I'm on the pavement. It's yours.",
      ],
    },
  ],

  carjackResist: [
    {
      lines: [
        "I'm not getting out of my own car!",
        "Grab the door again and see what happens!",
        "Help! Somebody grab him!",
        "I'm locking it! I'm locking it!",
        "Get off the handle!",
        "My car! My rules! Get off!",
        "I'm honking! Everyone look! I'm honking!",
        "I'll bite you! I swear I'll bite you!",
        "Not in a million years!",
        "No! Get out of my door, you lunatic!",
      ],
    },
    {
      when: { job: ['retiree'] },
      lines: [
        "I've had this car since before you were born! Get off!",
        "I'll set my handbag on you! It's very heavy!",
      ],
    },
    {
      when: { job: ['bartender', 'chef'] },
      lines: [
        "I throw drunks out every night! You're nothing!",
        "I've got a knife roll in the back seat! Don't make me!",
      ],
    },
    {
      when: { job: ['influencer'] },
      lines: [
        "I'm live! Everyone's watching you right now! Get off!",
        "Two hundred thousand people can see your face! Let go!",
      ],
    },
  ],

  carjackFlee: [
    {
      lines: [
        "Should have locked the doors! Go!",
        "Hang on to nothing, buddy!",
        "Lights are green! Thank god! Go!",
        "Mirror, signal, escape!",
        "Out of my way, everyone! Carjacker!",
        "Don't look back, just drive!",
        "Not on my watch!",
        "Phew! Go! Go!",
        "Wrong door, mister!",
        "Try the next one, loser!",
        "Pedal to the floor!",
        "Not stopping! Not stopping!",
      ],
    },
    {
      when: { job: ['tourist'] },
      lines: [
        "Rental insurance does not cover this! Bye!",
        "Which way? Any way! Away!",
      ],
    },
    {
      when: { job: ['gamer', 'student'] },
      lines: [
        "Speedrun! Speedrun!",
        "Driving lessons finally paid off!",
      ],
    },
  ],

  carjackPassenger: [
    {
      lines: [
        "I'm undoing the belt! I'm undoing it!",
        "Through the back door! Go!",
        "I'm out! I'm out the back!",
        "Please, the child lock! I can't open it!",
        "Let me out! The door's stuck!",
        "Mind the traffic! I'm getting out!",
        "We're out, we're out! Don't shoot!",
        "Not my business! I'm leaving!",
        "Out of the car, quick!",
        "I only met him an hour ago! I'm out!",
        "Leave the shopping! Out!",
        "Run for the shop! Go!",
        "Stay down and crawl out! Crawl!",
        "Please, I'm out! Please!",
      ],
    },
    {
      when: { job: ['influencer', 'gamer'] },
      lines: [
        "Bro, the stream! Forget the stream! Out!",
        "My laptop's in there! Never mind! Run!",
      ],
    },
    {
      when: { job: ['cabbie'] },
      lines: [
        "It's not my car, it's his! I'm just the fare!",
        "I didn't even pay yet! Never mind! Out!",
      ],
    },
  ],

  youTired: [
    {
      lines: [
        "Sit down for a minute. You look like you need it.",
        "You're walking like your bones are made of sand.",
        "Have you been up all night? Your eyes say yes.",
        "You look like you could sleep standing up. Like a horse.",
        "There's a bench right there. Go on. Sit.",
        "I'm tired just looking at you.",
        "Go home. The bed misses you.",
        "You look like you've been through the wringer.",
        "Long week, huh? Same here. Well, not that long.",
        "Running on empty, friend.",
        "Your eyelids are losing the fight.",
        "Get some sleep. Everything looks better after sleep.",
        "Hey, stay awake. You're swaying again.",
        "You look like a phone on two percent.",
      ],
    },
  ],

  youHungry: [
    {
      lines: [
        "Is that you growling? I thought there was a dog.",
        "You sound like a garbage disposal.",
        "Eat something, friend. You look pale.",
        "There's a diner open round the corner. Good pancakes.",
        "When's the last time you had a proper meal?",
        "My grandma would have fed you three times by now.",
        "I'd offer you something but all I've got is gum.",
        "Hunger makes everyone mean. Go eat before you get mean.",
        "That's the noise of a man who forgot breakfast.",
        "Here, have a cracker. It's a bit crushed.",
        "Get a pie or something. You sound desperate.",
        "Your stomach just interrupted me.",
        "Noodle place on the next block does big bowls.",
        "Okay, I heard that. Go get some food.",
        "Stomach talking again? It's got a lot to say.",
        "You look at food carts like they're old friends.",
        "Eat first. Then whatever's on your mind.",
        "You're hungry. I can see it in your face. And hear it.",
      ],
    },
  ],

  youDisguised: [
    {
      lines: [
        "Where'd you get that outfit? It looks borrowed.",
        "You're new around here? You look new. And sort of not new.",
        "I'd swear I've seen you before. Different clothes, though.",
        "That's a very forgettable look. Is that the point?",
        "You look like someone's cousin. Whose cousin are you?",
        "Your face rings a bell. A faint bell.",
        "Have you changed your hair? Or are you just a stranger?",
        "That's a nice coat. Looks like it's never been worn before today.",
        "Funny, I thought you'd be taller. I mean, whoever I thought you were.",
        "I can't quite place you. That bothers me.",
        "Are you an actor? You look like you're playing someone.",
        "Something's off about you, and I can't tell what.",
        "You've got the look of a man who just bought new clothes in a hurry.",
        "Huh. Never mind. Thought I knew you for a second.",
      ],
    },
  ],

  youInCar: [
    {
      lines: [
        "Are you lost? You look lost.",
        "I'm not interested, whatever you're selling.",
        "Can you turn the music down? I can't hear you.",
        "You can't stop in the middle of the street.",
        "Is that how you talk to people? Out the window?",
        "Your indicator's still on, by the way.",
        "Hi. Bye. Keep driving.",
        "Was that a question? I can't hear you over the engine.",
        "That's a lot of car for one guy.",
        "Your brake light's out. Just so you know.",
        "I'm going the other way, sorry.",
        "You'll get honked at stopping there.",
        "Are you following me? You've passed me twice.",
        "No, I'm not your fare. Try the taxi rank.",
        "Shout louder, mate. I'm on the pavement, not on the moon.",
      ],
    },
  ],

  youSwimming: [
    {
      lines: [
        "You're soaked. Did you go in after something?",
        "Why are you wet? It's not even raining.",
        "You look like you just escaped from a fish tank.",
        "You're dripping. You're actually dripping on my shoes.",
        "Did you fall off a boat? Was there a boat?",
        "You smell like the harbour. Strongly.",
        "There's weed in your hair. Pond weed.",
        "You've got a puddle forming under you.",
        "Did someone throw you in? Should I be worried?",
        "Your pockets are full of water. I can hear them slosh.",
        "Wet clothes in this wind? You'll freeze solid.",
        "You look like you swam across the lake. Did you?",
        "Please tell me you didn't swim in the canal.",
        "You need a hot shower. And maybe a tetanus shot.",
        "Is that a crab on your collar? Oh. No. Just a leaf.",
        "Swimming in your clothes. Bold choice.",
        "Did you lose a race with a boat?",
        "Hope your phone was waterproof.",
        "You look like a man who's had a very strange day.",
        "Get indoors, friend. You're turning blue.",
      ],
    },
  ],

  seeFire: [
    {
      lines: [
        "Everybody back! The petrol's going!",
        "There's someone near it! Get away from there!",
        "Did somebody set that on fire? On purpose?",
        "I can't breathe with this smoke!",
        "Call the fire engine! Is anyone calling?",
        "The paint's bubbling! Look at it!",
        "Move the bins! It'll catch the bins!",
        "Oh, that's going up. That's really going up.",
        "Don't film it, run! It'll blow!",
        "That's someone's car. Poor sod.",
        "Get across the street! Now!",
        "It's licking the building! Somebody do something!",
        "Is that a person in the front? No? Thank god.",
        "I've never seen flames that tall.",
      ],
    },
  ],

  explosionAfter: [
    {
      lines: [
        "I can't hear my own voice.",
        "Are those pieces of a car? On the roof?",
        "Somebody's bleeding over here!",
        "I've got dust in my eyes. Somebody help.",
        "Everything's raining down. Cover your head!",
        "Did it come from that car? It came from that car.",
        "Get away from the windows! There's more glass!",
        "That was not fireworks. That was not fireworks.",
        "My whole body's shaking. I can't stop it.",
        "I was standing right there. Thirty seconds ago.",
      ],
    },
  ],

  carAlarmLook: [
    {
      lines: [
        "Hey, is that your car? Doesn't look like your car.",
        "That's the third alarm this week on this street.",
        "Someone's trying the doors. I saw him.",
        "There he is. By the car. Hey!",
        "What did you do to it? Why's it screaming?",
        "Nobody ever comes running for these things, do they?",
        "That's a break in. That's what that is.",
        "Somebody's getting their stereo nicked.",
        "Stop touching that car!",
        "I'm looking right at you, buddy.",
        "Who leaves a car alarm that sensitive?",
        "Did you kick it? You kicked it, didn't you?",
        "That noise could wake the dead.",
        "Hey, the owner's going to be out any second.",
        "You're not even being subtle about it.",
        "I'm memorising your face. Just so you know.",
        "Is that a crowbar? Is he using a crowbar?",
        "Oh, look at him. Pretending he's not doing anything.",
        "Should I call someone? I feel like I should call someone.",
        "That window's smashed. That wasn't smashed before.",
        "Whoever owns that is going to be furious.",
        "Can't even walk down the street in peace.",
      ],
    },
  ],

  notorious: [
    {
      lines: [
        "I've seen your mugshot. You looked better in it.",
        "You're the one the bartender warned me about.",
        "Are you behaving yourself? You look like you're behaving yourself.",
        "My dad says your name like it's a swear word.",
        "Rumour is you've never once paid for a car.",
        "People round here still talk about that business on the avenue.",
      ],
    },
  ],

  hurtByYouLimb: [
    {
      lines: [
        "Not my arm. Please not my arm. I need it.",
        "I can feel it in my knee every time I breathe.",
        "My foot. You shot my foot. I can't believe you shot my foot.",
        "I can't hold anything. My hand just hangs there.",
        "It's my leg. I'm alive. I'm alive. I'm leaving.",
        "Please, I'm dragging my leg, I'm going, I'm going.",
      ],
    },
  ],

  seeBody: [
    {
      lines: [
        "He's got no shoes on. Why has he got no shoes on?",
        "There's a gun next to him. Don't touch the gun.",
        "Someone just left him here. Like rubbish.",
        "Wake up. Please wake up. Oh, he won't wake up.",
        "I knew him. I think I knew him. He sold papers on the corner.",
        "Nobody touch anything. I watch enough police shows.",
      ],
    },
  ],

  hitByCar: [
    {
      lines: [
        "My shoes came off. Both of them. How?",
        "You bounced me off your bonnet! Look at the dent!",
        "Is he stopping? He's not stopping!",
        "I need to sit. No. I need to lie down.",
        "My whole side is grazed. It's on fire.",
        "Every car in the city and I get the maniac.",
      ],
    },
  ],

  honkedAt: [
    {
      lines: [
        "Fine! Fine! Have the road!",
        "You'll be waiting longer if you keep that up.",
        "Do I look like a car to you?",
        "Lean on it a bit harder, I'm almost interested.",
        "Okay, I get it. You're very busy and important.",
        "One honk would have done it.",
      ],
    },
  ],

  copsNearby: [
    {
      lines: [
        "That helicopter's going round and round. Somebody's hiding.",
        "Two police cars just flew past. No sirens. That's worse.",
        "They've got the dogs out. Must be serious.",
        "My street's taped off. I can't even get home.",
        "Sirens all night. Nobody on my block slept.",
        "They searched the laundromat. The laundromat. Who hides in a laundromat?",
        "That's a lot of officers for one block.",
        "I saw a roadblock on the bridge. Cars backed up for ages.",
      ],
    },
  ],

  knownWantedHigh: [
    {
      lines: [
        "There are soldiers on the corner. Soldiers. Please go away from me.",
        "The whole street's empty because of you. Everyone ran.",
        "They told us to lock our doors. I couldn't get to my door.",
        "Please, there's a curfew. There's a curfew because of you.",
      ],
    },
  ],

  rainComplain: [
    {
      lines: [
        "Even the pigeons have gone inside.",
        "My umbrella turned inside out. Twice.",
        "This is not weather. This is a punishment.",
        "I'm going to have to wring out my socks on the bus.",
      ],
    },
  ],

  carStolenShout: [
    {
      lines: [
        "I'm still holding the keys! How did you start it?",
        "Not again! That's the second time this year!",
        "My dog's in there! My dog! Come back!",
        "I left it running for one minute! One minute!",
      ],
    },
  ],
};
