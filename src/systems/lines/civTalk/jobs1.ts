/** Chat and comebacks: barista, tech, retiree, student, fisher, busker, nurse, chef, courier. */
import { J, type JobLines } from './util';

export const JOBS1: JobLines = {
  smalltalk: [
    // ---- barista ----
    J('barista', `
      I've made four hundred oat lattes today and I can still smell them in my sleep.
      Pro tip: never order the seasonal special. It is just syrup with a marketing budget.
      My shift starts at five. In the morning. On purpose. Someone explain that to me.
      People tip better when it rains. Nobody knows why. I have theories.
      The guy in the grey hoodie orders a large water every day and sits there for six hours. Respect.
      You look like a double shot kind of person. Am I wrong? I'm never wrong.
      If you ever need the bathroom code, it's the year the shop opened. Everyone guesses it eventually.
      The milk steamer screams like a kettle with a grudge. I hear it when I close my eyes.
      We have a regular who orders a small coffee in a large cup. Extra room for his feelings, he says.
      I can tell how someone's day is going by how they say the word decaf.
      The grinder broke at seven this morning. Longest forty minutes of my life. People cried.
      My manager calls the tip jar the gratitude vessel. Nobody else calls it that.
      Somebody tried to pay me in foreign coins today. I took them. I'm going on holiday one coin at a time.
      If someone spells your name wrong on the cup, it's not personal. It's the noise. And sometimes it's personal.
      The trick to latte art is not caring. The second you care, it turns into a potato.
      The pastry case is a lie after two in the afternoon. Everything in there is from this morning.
      I mop the same patch of floor by the door forty times a day. It's always wet. It's my nemesis.
      We sell a muffin the size of a small dog. People buy it every time.
      Half the city runs on what comes out of my machine. Feels like I should get a medal. Or a nap.
      There's a lady who brings her own cup, her own spoon and her own sugar. She just rents the coffee.
      I've worked in four cafes on this side of town. Same espresso machine in all of them. Same burn on my wrist.
      Closing shift is the best. The chairs go up, the music goes loud and nobody asks for oat milk.
      Every morning someone asks if we're open while standing inside, holding a menu. Yes. We are open.
      The coffee beans come from three continents and I still drink the burnt stuff from the bottom of the pot.
      Want a free tip? Ask for the small in a medium cup. Same price, more milk. You didn't hear it from me.
      I'm on my break. Fifteen minutes. I'm spending it standing still. It's glorious.
    `),
    J('barista', `
      I'm saving up for a ceramics wheel. Coffee's the day job, pottery's the dream.
      My band plays Thursday at the bar by the pier. Three people came last time. Two were my parents.
      I moved here for art school and stayed for the coffee job. That's the honest version.
      My roommate and I take turns being broke. This month it's my turn.
      I've got a tattoo of a coffee bean. I regret nothing. I regret a little.
      Everyone my age works two jobs and calls it a side hustle. It's just two jobs.
    `, { age: 'young' }),
    J('barista', `
      I've been pulling shots for twenty years. My forearms are the strongest part of me.
      I used to manage a whole restaurant. Now I just make coffee, and I sleep better.
      My kids think it's funny their mother knows every regular's order and not their birthdays. I know their birthdays.
      There was a time when a coffee was just a coffee. Now there are seventeen sizes and a loyalty card.
      People think this is a young person's job. My knees agree with them.
    `, { age: ['adult', 'old'] }),
    J('barista', `
      Men keep writing their numbers on the receipts. Sir, I have a till full of receipts.
      I've got my hair tied up so tight for work I get a headache by noon.
      The ladies from the bank upstairs come down in a pack at ten. Eight orders, eight changes.
    `, { sex: 'f' }),
    J('barista', `
      Customers call me sweetheart, buddy, chief and pal. Nobody reads my name tag. It's right here.
      I've got a beard and an apron. I'm what people picture when they hear the word cafe. It's a curse.
      My dad thinks working in a coffee shop is a phase. It's been nine years, Dad.
    `, { sex: 'm' }),

    // ---- tech ----
    J('tech', `
      We're basically building a calendar app, but with feelings. Series B, baby.
      I haven't seen the sun since the reorg. Is it still yellow?
      My standup ran forty minutes. Nobody stood. Nobody was up.
      Do you also hear the word synergy in your nightmares, or is that just me?
      I commute two blocks on an electric scooter and I still complain about it.
      The free snacks at work are the only reason I own pants.
      Rent here is so high I'm thinking about living in the office. Legally. Ish.
      If the deploy fails tonight, I'm moving to a farm. A goat farm.
      I'd tell you what my company does, but honestly, I'm still not sure.
      Somebody pushed a fix on Friday afternoon. We don't speak of him anymore.
      My laptop has more stickers than memory.
      I've been in three meetings today about having fewer meetings.
      My job title changed four times this year. Same desk, same chair, same bugs.
      The office has a nap pod. Nobody uses it because everyone's afraid of looking lazy.
      I spent all morning fixing a bug I wrote last week. Past me is the worst coworker I've ever had.
      Our mission statement is nine paragraphs long. I've read the first one.
      They gave us a ping pong table instead of a raise. I'm getting really good at ping pong.
      I talk to computers all day. Talking to a real person is a nice change. Weird, but nice.
      Everyone says the city's full of tech money. You should see my bank account. Full of nothing.
      I'm on call this week, so my phone could scream at any moment. Don't take it personally.
      Half my job is reading error messages. The other half is pretending I understood them.
      There's a bike in our office lobby hanging on the wall like art. Nobody knows whose it is.
      My manager is younger than me and says circle back about forty times a day.
      I wrote a program to order my lunch for me. Now it orders the same salad every day and I can't stop it.
      The coffee machine at work has a screen and a login. I miss coffee machines that just made coffee.
      Do you ever think about how the whole city runs on code written at two in the morning by tired people? I do.
    `),
    J('tech', `
      I've had four jobs in three years. Everyone does that here. Loyalty is for dogs and banks.
      My parents still think I fix computers. I tried explaining. I gave up.
      My group chat is just six engineers complaining about the same three things.
      I get paid well and I still eat cereal for dinner. It's not money, it's time.
      My mom asked if my job is safe. I said nothing is safe. She did not like that.
    `, { age: 'young' }),
    J('tech', `
      I've been writing code since before half my team was born. They think I'm a fossil. A fossil who fixes their stuff.
      Every five years the whole industry rediscovers an idea from the nineties and gets very excited about it.
      I have two kids and a mortgage and I still get asked if I know any good bars. I know a good couch.
      They want me to be a manager. I don't want to manage people. Computers at least do what you tell them.
      I used to love this job. Now I mostly love the pension plan.
    `, { age: ['adult', 'old'] }),
    J('tech', `
      In every meeting someone repeats what I said ten minutes earlier and gets the credit. Every time.
      Women in tech panels. I've been on six. Still the only woman on my actual team.
      I mentor two juniors and I still get asked if I'm the office manager.
    `, { sex: 'f' }),
    J('tech', `
      I own nine identical grey shirts. It saves time in the morning. That's my excuse.
      My girlfriend says I explain things too much. Then she asks why the internet is slow.
      I built my own keyboard. It took a month. I type exactly as fast as before.
    `, { sex: 'm' }),

    // ---- retiree ----
    J('retiree', `
      Forty years I lived on this street. Back then a sandwich cost a quarter and the fog was free.
      I walk to the water every morning. Doctor says it's good for my knees. My knees disagree.
      My grandson says I should get on the internet. I told him I was on it before he was born.
      You young people walk so fast. Where is everyone going? The water isn't moving.
      There used to be a dance hall right where that bank is. Saturday nights were something.
      I feed the pigeons. Don't tell the sign that says not to. The sign and I have an understanding.
      Wear a jacket. It's never as warm as it looks in this city. Never.
      They put a coffee shop where the hardware store was. Now where do I buy one screw?
      I do the crossword every day in pen. I make mistakes in pen too. It keeps me honest.
      My doctor is twelve years old. I swear it. He had a cartoon on his socks.
      I count the buses that go by. Not for anything. Just to see if they keep their word.
      I've got a pill for the morning, a pill for the evening, and a pill to remember the other two.
      The bench by the fountain is mine from ten till noon. Everybody knows it. The pigeons know it.
      My son calls me every Sunday at six. If he's late, I call him at six-oh-five and tell him.
      When I was your age, the whole waterfront smelled like fish and nobody minded. Now it smells like candles.
      I worked forty-two years and they gave me a clock. I don't need a clock. I've got nowhere to be.
      I go to the library to read the papers. All of them. I've got the time and they've got the chairs.
      Do you know how to make the phone bigger? The letters. They keep getting smaller.
      I've seen this city burn down, flood, boom and go broke. Twice each, some of them.
      Every year the city repaints the crosswalks and every year it takes me longer to cross them.
      You know what I miss? Milk in glass bottles on the doorstep. It tasted colder.
      I take the long way home past the park. The short way has a hill that hates me.
      My wife and I used to dance at the bandstand on Fridays. I still go. I just sit now.
      Thirty-one years I drove a delivery truck in this town. I know every pothole by its first name.
      People ask me the secret to a long life. I tell them soup. I've no idea, but soup can't hurt.
      Don't trust anyone who says the good old days were good. They were just old. And we were young.
    `),
    J('retiree', `
      My late husband proposed on a cable car. It stopped halfway up the hill and he got nervous.
      I play bridge on Tuesdays with three women who cheat. I cheat too. Nobody's ever won fairly.
      My granddaughter dyed my hair purple for a joke. I kept it. The ladies at church are furious.
      I knit hats for the hospital babies. Three hundred and some so far. I lost count after two hundred.
      I bake on Sundays. My neighbours pretend they're not waiting by the window. They are.
      My hip is made of metal now. I set off the alarms at the airport. Makes me feel dangerous.
    `, { sex: 'f' }),
    J('retiree', `
      I was a machinist for thirty-eight years. Still got all ten fingers. Count them if you like.
      My wife sends me out for a walk every afternoon so she can watch her programs in peace. Fair trade.
      I go down to the hardware store to look at the tools. Don't buy anything. Just look. It's my museum.
      In the service they taught me to make a bed you could bounce a coin off. I still do it. Nobody notices.
      I've been growing tomatoes on my balcony for twenty years. This year the squirrels got every one.
      Every barber I ever had has retired or died. The new one talks too much. Like me.
    `, { sex: 'm' }),
    J('retiree', `
      I like the early hours. The city's quiet and nobody's honking yet. Even the gulls are still asleep.
      Up at five every day. Fifty years of work and the body still thinks it has a shift.
    `, { time: 'morning' }),
    J('retiree', `
      I shouldn't be out this late at my age. But the television was all reruns, so here I am.
      My daughter would have a fit if she knew I was walking around at this hour. Don't tell her.
    `, { time: ['evening', 'night'] }),

    // ---- student ----
    J('student', `
      Midterms next week and I'm out here vibing. It's a strategy.
      I have three part-time jobs and one full-time anxiety.
      My roommate labels his eggs. Each egg. With a date.
      I'm majoring in philosophy, so I can't afford lunch but I can explain why.
      Library closes at midnight. I close at about nine.
      Do you know anywhere cheap to eat around here? Like, actually cheap. Not cheap for here.
      My professor says I have potential. I say she should see me after coffee.
      Group project. Four people. One of them is me doing everything. Classic.
      I've eaten instant noodles four nights in a row. I'm going for a record.
      My essay is due at midnight. I've written the title. It's a really good title.
      I switched majors twice. My parents have stopped asking what I study. They just ask if I'm eating.
      The textbook for one class costs more than my bike. I bought the bike instead.
      My student loan has its own personality now. It's mean.
      I live with four people in a flat meant for two. One of them lives in the cupboard. By choice.
      There's a professor who ends every lecture with a cliffhanger. I hate how well it works.
      I took a class at eight in the morning to prove I could. I could not.
      My lab partner smells like soup. Every week. A different soup.
      I nap between classes on the bench by the science building. The pigeons know me.
      I'm doing a study on sleep for my psychology class. I'm also the only subject. Results are bad.
      Everyone says these are the best years of your life. That's honestly a little scary.
      I sold my old textbooks to buy new textbooks. It's a circle. A very expensive circle.
      I've got a free museum pass with my student card. I've used it once. To use the bathroom.
      My bank texted me to ask if I was okay. My bank. They saw the account.
      The campus coffee is free during exams. It tastes like they know you'll drink it anyway.
      I'm going to change the world. Right after I find a clean pair of socks.
      I spent four hours making a study timetable. Then I needed a nap.
    `),
    J('student', `
      My friends and I have a group chat just for complaining about our group chats.
      My mum sends me care packages with vitamins and a note that says eat a vegetable. I eat the note.
      I'm studying nursing. Everyone tells me to toughen up. I cry at dog adverts.
      I cut my own hair to save money. Don't look too closely. Actually, look. It's art.
      Walking home from the library at night, I call my sister the whole way. She falls asleep halfway.
    `, { sex: 'f' }),
    J('student', `
      I joined the rowing club to meet people. Now I meet the river at six in the morning. Every morning.
      My dad keeps asking when I'm getting a real job. I'm learning to do taxes. For a real job.
      I grew a moustache for a charity thing. I raised forty dollars. I can't shave it, people paid for it.
      I play five-a-side on Thursdays. I'm the reason we lose. But I bring the oranges.
      My roommate and I have one frying pan between us. It's the most important thing we own.
    `, { sex: 'm' }),
    J('student', `
      I'm a mature student. Thirty-four and back in a lecture hall with kids who call me sir.
      Went back to school after ten years of work. The homework hasn't changed. My back has.
    `, { age: ['adult', 'old'] }),
    J('student', `
      Out late? Same. The library kicked me out and I'm too wired to sleep.
      This is the hour I do my best thinking and my worst decisions.
    `, { time: 'night' }),

    // ---- fisher ----
    J('fisher', `
      Crab season opens soon. Then I don't sleep for a month. Best month of the year.
      The sea lions by the pier stole my lunch again. Grown animal. Took the whole bag.
      Fog rolls in at four like clockwork. You learn to read it or you get lost out there.
      Tourists ask if the fish is fresh. Buddy, it was swimming this morning. It was angrier than you.
      Gulls are just flying lawyers. They'll take everything you own and scream about it.
      Diesel's gone up again. Every year the fish get smaller and the fuel gets pricier.
      You want a bite from the quay, go at slack tide. Fish are lazy, same as people.
      Worms catch more than fancy lures. Don't let the shop tell you different.
      Eels come out at night. Catfish too, in the lake. Bring a torch and some patience.
      I've pulled up a bicycle, a phone, a wedding ring and a boot. Never the other boot.
      The canals have more fish than you'd think. Also more shopping trolleys than you'd think.
      My hands smell of bait no matter what I scrub them with. My wife calls it my cologne.
      You can tell the weather by the gulls. If they sit on the water, rain's coming. Mostly.
      The fish market pays fair for a good catch. Pawn shop pays like it's doing you a favour.
      Sat on that quay for six hours yesterday. One fish. Tiny thing. Let him go. He needed it more.
      The river's best at dawn. Mist on the water, nobody around, just you and the tide.
      Keep your line out of the boat lanes. Jet skis will take your whole rig with them.
      My boat's older than me and in better shape. Most days.
      People think fishing is relaxing. It is, until the fish bites. Then it's a fight.
      The lake by the park has carp the size of a small dog. Smart too. They know bait when they see it.
      There's a spot under the old bridge where the big ones sit in the shade. I'm not telling you which bridge.
      Thirty knots of wind and a full hold. That's a good day. Most days are neither.
      Never eat the fish from the canal right by the warehouses. Trust me on that.
      I fixed my net with dental floss once. Held for a whole season. Better than the net.
      The sea gives and the sea takes. Mostly it takes my sunglasses.
      Every fisherman has a story about the one that got away. Mine was real. It had a face like my uncle.
    `),
    J('fisher', `
      Thirty years on the water and I still get seasick on bad days. Don't tell anyone.
      My father fished this bay, and his father. I'm the last one. My kids sell insurance.
      These knees have been on a wet deck since I was fourteen. They creak louder than the hull.
      Back in my day the whole harbour was fishing boats. Now it's yachts with names like Second Wind.
      I sold my boat last year. Still come down every morning to see who's going out. Can't help it.
      I remember when you could fill a bucket off the pier in an hour. Now you fill it with patience.
    `, { age: 'old' }),
    J('fisher', `
      I'm saving for my own boat. Right now I crew for a guy who yells at the fish. And me.
      My friends go clubbing on Friday. I go to bed at eight so I can be on the water at four.
      I learned to fish from videos online. The old guys on the pier laugh at me. Then I outfish them.
    `, { age: 'young' }),
    J('fisher', `
      The men down at the docks call me the lady with the rod. I've got a name. I've also got the biggest catch this month.
      My husband doesn't fish. He just eats what I bring home and says it's a bit small.
      I go out alone in the early morning. Nothing quieter in this city. Nothing.
    `, { sex: 'f' }),
    J('fisher', `
      Rain's good for fishing. The fish don't mind getting wet, so why should I?
      Everybody packs up when it rains. More quay for me.
    `, { weather: 'rain' }),

    // ---- busker ----
    J('busker', `
      I know four songs and I play them very confidently. That's the whole act.
      Somebody once tipped me a sandwich. Still the best gig I ever had.
      Acoustics on this corner are perfect. The bank building bounces the sound right back.
      You want a request? I can do anything, as long as it's one of my four songs.
      Rainy days are tough. Wet guitar, wet me, dry hat. The hat stays empty.
      I was almost famous once. Opened for a band that opened for a band you might know.
      Don't clap too loud, the guy upstairs throws shoes.
      Kids are my best audience. They dance, they stare, then their parents drag them off. No tip.
      A pigeon sat on my case for an hour today. Best listener all week.
      I've got a spot by the metro steps at rush hour. Everybody's too busy to stop, but some throw coins on the run.
      My throat's shot by four in the afternoon. I hum the last hour. People think it's a style.
      The trick is a few coins in the case to start. Nobody wants to be the first.
      A man asked me to stop playing so he could take a phone call. I played louder. Artistic choice.
      I had a slot at the jazz place last spring. Paid in drinks. I drank the fee.
      Every busker in the city has a corner. Take someone else's and there'll be words. Musical words.
      I write songs about the people who walk past. You might be in one by tonight.
      I tune this guitar about every ten minutes. The sea air gets into the strings.
      Tourists film me for their videos and never tip. I'm in four hundred holiday albums.
      I've been playing the same corner for six years. The shopkeepers bring me tea now.
      If you're going to sing along, at least be in the same key as me.
      Played for a wedding party walking past last week. They gave me a slice of cake and a fiver.
      My busking licence is laminated. I'm very proud of it. Nobody has ever asked to see it.
      A lady cried at my sad song today. Then she put in a button. Just a button.
      Best money is Friday nights outside the bars. Worst is Monday mornings outside anything.
      Wind takes the notes right off the page. I play from memory now. Mostly memory.
    `),
    J('busker', `
      I'm doing music college in the day and this at night. This pays better.
      My parents wanted me to be a dentist. I said I'd play them a song about it. They didn't want it.
      I post clips of the best crowds. One got a thousand views. My mum shared it nine times.
    `, { age: 'young' }),
    J('busker', `
      I played in clubs for twenty years. Now I play on the street. Honestly, the street listens better.
      Been on this corner so long the council put the bin where my amp used to go. We negotiated.
      My fingers aren't as fast as they were. I play slower now. People think it's soulful.
    `, { age: ['adult', 'old'] }),
    J('busker', `
      Men think a woman with a guitar wants their opinion on my chord changes. I don't.
      I sing harmonies with myself on a loop pedal. It's like a choir of me. A tired choir.
    `, { sex: 'f' }),
    J('busker', `
      I've got the hat, the harmonica rack and the beard. I'm practically a postcard.
      My voice drops an octave after midnight. That's when I do the sad ones.
    `, { sex: 'm' }),
    J('busker', `
      Night crowd's the best. They're happy, they're loose with their change, and they sing.
      Late at night the songs get slower. So do the people walking past.
    `, { time: ['evening', 'night'] }),

    // ---- nurse ----
    J('nurse', `
      Twelve-hour shift. I'm running on vending machine crackers and spite.
      Wear a helmet on those scooters. I am begging you. I am begging the whole city.
      Wend General is busy tonight. Full moon. It's always the full moon.
      You learn to sleep anywhere. I once napped standing up in the lift.
      If you ever end up in my ward, please don't tell me how it happened. I already know it was dumb.
      My feet hurt in places I didn't know feet had.
      Hydrate. Seriously. Half my patients just forgot water exists.
      I've got three pens in my pocket and I can never find one.
      The night shift is a different country. Different rules, different food, different jokes.
      A patient asked me to marry him today. He was eighty-nine and very confused. I said maybe.
      I wash my hands about sixty times a shift. My skin has given up.
      Every time I sit down, a call bell goes. Every single time. I think they can sense it.
      Hospital coffee and hospital biscuits. That's the diet. I'm not recommending it.
      We had a man come in with a spoon stuck somewhere. Don't ask where. You don't want to know.
      My scrubs have cartoon dogs on them. Helps with the kids. Also with the grown men who are scared.
      People say thank you more at four in the morning. Something about that hour makes them honest.
      I can find a vein in the dark, in a moving ambulance, in a hurry. Can't find my car keys.
      The doctors get the credit. We get the cards and the chocolates. I prefer the chocolates.
      Most of my job is listening. The other part is making people drink water.
      I've seen more of this city's bad nights than the police have. We just don't write it down as much.
      If you're ever bleeding, the hospital is the big building with the red cross. Don't wait it out at home.
      I eat my lunch at three in the morning standing at the counter. Feels normal now.
      Wear sunscreen, sleep eight hours, don't drink and ride bikes. There. That's my whole job.
      I can sleep through any alarm except the one at work. That one I hear in my dreams.
      On my day off, I just lie on the sofa and don't take anyone's blood pressure. Bliss.
    `),
    J('nurse', `
      Three years qualified and I already sound like my old ward sister. Wash your hands, young man.
      My friends think nursing is like on television. It is not like on television. Nobody's that clean.
      I'm still paying off the course. I'll be paying it off when I'm a patient here myself.
    `, { age: 'young' }),
    J('nurse', `
      Twenty-five years on the wards. I've seen the hospital rebuilt twice and the car park get dearer every time.
      I trained half the doctors in that building. Some of them still look nervous when I walk in.
      I'll retire one day. Then I'll volunteer here, because I won't know what else to do with myself.
    `, { age: ['adult', 'old'] }),
    J('nurse', `
      Patients call the male nurses doctor and me love. Every shift.
      My daughter wants to be a nurse. I'm trying to talk her into accountancy.
    `, { sex: 'f' }),
    J('nurse', `
      People keep asking where the real nurse is. Right here, mate. I'm the real nurse.
      I'm the one they call when someone needs lifting. Six foot two of tired.
    `, { sex: 'm' }),
    J('nurse', `
      Just off a night shift. If I say something strange, my brain is still at the ward.
      The sun's too bright after a night on the wards. Everything looks like a lab light.
    `, { time: 'morning' }),

    // ---- chef ----
    J('chef', `
      Kitchen's a hundred degrees and the fryer has opinions.
      Ever had sourdough from the Wharf? The starter is older than both of us.
      I burned my arm on the flat top so many times it's basically a map now.
      Family meal is the only time I eat sitting down.
      Customers ask for it medium well, but pink. Sir. Pick a lane.
      The noodle place on Lantern Row is the best in the city. Do not tell them I said that.
      When I open my own place, it's going to be six tables and no substitutions.
      I've chopped so many onions I don't cry at films anymore. All used up.
      Saturday dinner rush is a war. You come out the other side smelling of garlic and victory.
      A food critic came in last week. I knew because he photographed the salt.
      I eat cereal at home. After twelve hours of cooking, I don't want to look at a pan.
      The dishwasher is the most important person in the kitchen. Fight me on that.
      Every chef has a knife nobody else touches. Touch mine and we'll have a conversation.
      I can tell when a steak is done by poking it. I can't tell when I'm done. I just keep going.
      We had a mouse in the dry store. Named him Chef. He had better hours than me.
      Butter. That's the secret. Whatever the question, it's butter.
      Ninety covers tonight and one of the burners is out. I'm cooking on hope.
      I make the same sauce two hundred times a week and I still taste it every time.
      Customers send back food for being too hot. Too hot. It just came out of an oven.
      There's a ticket machine in the kitchen that I hear in my sleep. Clack, clack, clack.
      Diners on the corner are underrated. Good eggs at three in the morning, no fuss. Respect.
      My mother says my cooking is fine. From her that's a medal.
      The worst sound in a kitchen is a quiet pass. Means something's late.
      I go to the fish market at five to pick my own. The guys there have opinions about my opinions.
      A good knife and a sharp stone. That's all you need. Everything else is gadgets.
    `),
    J('chef', `
      I'm a commis chef. That means I peel things and get shouted at. I love it.
      I trained in a school kitchen with a teacher who threw spoons. Prepared me for everything.
      My friends want me to cook for every party. I want to eat at their party. That's the point of a party.
    `, { age: 'young' }),
    J('chef', `
      Thirty years in kitchens. My hearing's half gone from the extractor fans.
      I had my own restaurant once. Closed it after nine years. Best and worst decade of my life.
      Young cooks now plate everything with tweezers. I plate with a spoon and a prayer.
    `, { age: ['adult', 'old'] }),
    J('chef', `
      Being the only woman on the line used to mean being the loudest. I'm still the loudest.
      I run the pastry section. It's the calm corner. Calm and full of sugar and fury.
    `, { sex: 'f' }),
    J('chef', `
      My missus says I smell like a chip shop when I get home. I say thank you.
      Head chef started calling me the bear. Big hands, fast temper, makes great bread.
    `, { sex: 'm' }),
    J('chef', `
      Off at last. Kitchen closed at eleven, I closed at about nine.
      This is when chefs eat. Midnight snacks. Everybody else is going to bed and we want a full meal.
    `, { time: 'night' }),

    // ---- courier ----
    J('courier', `
      Up that hill with eleven pizzas. My legs filed a complaint.
      The app says six minutes. The hill says twenty. The hill always wins.
      Doormen in the Financial District won't let you past the lobby. I leave everything with the plant.
      Best tip I ever got was a hundred bucks and a hug. Worst was a coupon for the same app.
      Watch out for the cable car tracks on a bike. I learned that one the hard way.
      Rain doubles the orders and halves the visibility. Big money, bigger bruises.
      If you see a bike with a cooler box flying past, that's me. Don't step out.
      I know every back alley shortcut in this city. Some of them aren't strictly shortcuts. Or legal.
      People give five-star ratings and then complain the fries were cold. They were on a bike for ten minutes.
      Third floor walk-up with no lift and a dog that hates me. Every Tuesday.
      Car doors are the enemy. Someone opens one without looking, you're kissing the window.
      I delivered soup to the same apartment four days in a row. I think the guy's lonely. I stayed a minute.
      Some buildings have codes, some have buzzers, and some just have a guy who yells down from the window.
      My bike's held together with tape and stubbornness. Same as me.
      I eat in between drops. A slice in one hand, phone in the other, steering with my knees.
      Never deliver to a party. You get stuck in the doorway with forty people asking if it's theirs.
      Taxis cut me up all day. Buses too. A bus is just a taxi that hates you more.
      Somebody once tipped me in old concert tickets. The band was terrible. Kept them anyway.
      I can tell what time it is by what people order. Coffee, salads, burgers, then fried chicken at two.
      I wear three layers in the morning and peel them off one per hill.
      The hospital gets a lot of late orders. Nurses order the best stuff. They know what they need.
      There's a guy in the Heights who tips in coins. Exact change. Always seven cents short.
      My knees click on the pedals. My mechanic says it's my bike. My doctor says it's my knees.
      A man made me wait ten minutes, then asked why his food was late.
      I clocked a hundred and twenty kilometres today. On a bike. In this city. Somebody give me a medal.
    `),
    J('courier', `
      I'm doing this till my band takes off. Five years so far. Band's still on the runway.
      My mum thinks I'm a cycling athlete. In a way, I am. Unpaid, uninsured, but athletic.
      I race the other riders to the restaurants. Nobody knows we're racing. I'm winning.
    `, { age: 'young' }),
    J('courier', `
      I drove a van for fifteen years. Now I ride a bike for half the money and twice the legs.
      Delivering is fine. Climbing three flights with a slow-cooked stew at my age, less fine.
    `, { age: ['adult', 'old'] }),
    J('courier', `
      Customers see a woman at the door and look past me for the delivery guy. I am the delivery guy.
      I keep a whistle on my keys for the dark buildings. Never needed it. Never taking it off.
    `, { sex: 'f' }),
    J('courier', `
      Late orders are the best tips and the strangest doors. Last night a man answered in a full suit of armour.
      After midnight it's all chips and regret. I'm the regret's delivery service.
    `, { time: 'night' }),
    J('courier', `
      Wet roads, wet brakes, wet me. Rain is money and misery on the same ticket.
      I've got a bin bag over the cooler box. Professional equipment.
    `, { weather: 'rain' }),
  ],

  retort: [
    J('barista', `
      I deal with worse than you before seven in the morning.
      Wow. I hope your next coffee is lukewarm.
      Cool. Say that to my manager, he loves feedback.
      I'll remember your face next time you order. Enjoy your decaf.
      That's adorable. Next, please.
      I've been yelled at over foam. You're not even in the top ten.
      I'm writing your name on a cup wrong for the rest of your life.
      Is that it? The milk steamer insults me better.
      Sure. And I'm the queen of the coffee beans.
      You talk like someone who drinks three energy drinks for breakfast.
      Thank you for your feedback. It's going straight in the grounds bin.
      I'd be offended, but I've got nine orders waiting.
      Customer service smile. See it? That's all you're getting.
      You must be fun at brunch.
      Great. Now I've got a story for the break room.
    `),
    J('tech', `
      Okay. Logged. Ignored.
      That's a lot of energy for a Tuesday.
      I've had code reviews meaner than you.
      Your argument has a bug in line one.
      Closing this ticket as won't fix.
      Wow. Let me mark that as low priority.
      I'll file that under things nobody asked for.
      Did you write that insult yourself or copy it from somewhere?
      I've been yelled at by servers at three in the morning. You're nothing.
      Error. Opinion not found.
      Have you tried turning your personality off and on again?
      That's a feature request, and it's rejected.
      I've debugged worse than you with my eyes shut.
      Cool story. Needs more testing.
      I'm muting this conversation.
    `),
    J('retiree', `
      I have outlived better men than you.
      In my day we had manners. And worse insults, frankly.
      Hah. Is that the best you have? Go home.
      I've got socks older than you and they've got more sense.
      My hearing aid is off, dear. Try again in writing.
      I buried two husbands and a landlord. I'm not scared of you.
      Your mother would be ashamed. I'd tell her myself if I knew her.
      Young man, I was insulting people before your parents met.
      Oh, go and bother someone with less time left. Wait, that's me. Never mind, go anyway.
      I've had more manners from a parking meter.
      You'll be old one day. And still rude. What a life.
      I fought for this country so you could talk rubbish on the street. Enjoy it.
      That's nothing. You should hear my bridge club.
      Pfft. I've had colds that were more frightening.
      Keep walking, sonny. I've got a cane and a long memory.
    `),
    J('student', `
      That's not even original.
      Okay boomer. Or whatever you are.
      I'm too broke to care what you think.
      Cool. I'll add that to my list of trauma. It's a long list.
      I've survived exam season. You're cute.
      I'm going to write an essay about people like you. It'll be peer reviewed.
      Wow, you peaked in school, didn't you.
      Bold words from a man with that haircut.
      Okay, but did you read the assigned reading? No? Didn't think so.
      I've got a deadline in four hours. Your opinion is not on the syllabus.
      Sure, grandad.
      You're giving midlife crisis energy.
      My lecturer says worse things to me about my essays.
      Okay, I'll tell my therapist. Oh wait, I can't afford one.
      Thanks for the content. I'm posting this.
    `),
    J('fisher', `
      I've been yelled at by better-looking storms.
      Say that on my boat. I dare you.
      You smell worse than my catch, and that's saying something.
      I've gutted fish smarter than you.
      You'd last ten minutes on a trawler. Five if it's choppy.
      Cast off, mate. Go on.
      Gulls have better manners, and they steal.
      I've hauled nets heavier than your opinions.
      Throw that back. It's undersized.
      You've got the brains of bait.
      Easy there, sardine.
      I've seen bigger mouths on a bass.
      Go jump off the end of the pier. Take the long way.
      I've had worse things said to me by the tide.
      Keep flapping. That's what fish do before they stop.
    `),
    J('busker', `
      Critic, huh? Get in line.
      I'll write a song about you. It'll be short.
      Your loss, man. This is art.
      I've been heckled by drunks with better rhythm.
      That's going in the chorus. Thanks.
      Sure. Throw a coin first, then insult me.
      You're flat, buddy. Way flat.
      I play for the people. You're not people.
      I'll dedicate the next one to you. It's in a minor key.
      I've been booed by better crowds.
      Cool, cool. You want to hear the one about the angry guy?
      I've had pigeons with more taste.
      That's not a heckle, that's a cry for help.
      You'll be humming my song tonight. Bet you a fiver.
      Thanks. Every great artist needs one hater.
    `),
    J('nurse', `
      I've been thrown up on by nicer people.
      Careful. I know where all your important organs are.
      I'm too tired for this. Move.
      I'll see you in my ward one day. I'll remember this.
      You have the bedside manner of a bedpan.
      I've had patients bite me. You're barely trying.
      Sir, I've been awake for nineteen hours. Choose your next words carefully.
      Is that your blood pressure talking? Get it checked.
      I've heard worse from people coming round from anaesthetic.
      Lovely. I'll put it in your notes. Difficult patient.
      Breathe in. Breathe out. Walk away. That's my professional advice.
      I've got a needle in my pocket with your name on it.
      You'd faint at the sight of a paper cut.
      Mm-hm. I'm going to need you to take that down a notch.
      If you need a doctor for that mouth, I can recommend one.
    `),
    J('chef', `
      Chef has called me worse. In two languages.
      You wouldn't last a single dinner rush.
      Go eat something. You're cranky.
      I've had tickets ruder than you.
      You're undercooked, my friend.
      Get out of my kitchen. I mean, my street.
      I've been shouted at by men holding cleavers. You're holding nothing.
      Your attitude needs more salt. Actually no, less.
      That's half-baked, like everything else about you.
      I've cooked for food critics. You don't scare me.
      Go on, send it back. See if I care.
      I'd cook you a meal, but I don't do bland.
      Hot oil has said worse to my arms.
      You've got the taste of a microwave dinner.
      Yes, chef. Now go away, chef.
    `),
    J('courier', `
      I'm on the clock, I don't have time to care.
      One star for you, buddy.
      Rude. I'm still delivering faster than you walk.
      I deal with angry customers every day. You're not even hungry.
      I'll leave your attitude at the wrong door.
      Your order's been cancelled. Permanently.
      I outran a bus today. I can outrun this conversation.
      Thanks. I'll mark you as do not deliver.
      I've been honked at by better than you.
      Cool. My legs could kick harder than your words.
      You're the human version of a broken buzzer.
      I've had customers rate me lower. And they ate the food.
      Keep yapping. I've got eleven pizzas getting cold.
      I'll put you in the notes. Rude. Beware.
      I've been doored by nicer people.
    `),
  ],
};
