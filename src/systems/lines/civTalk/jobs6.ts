/** Plain everyday chat for every job: the ordinary, slightly flat small talk people really make. */
import { J, type JobLines } from './util';

export const JOBS6: JobLines = {
  smalltalk: [
    J('barista', `
      Busy morning. It's calmed down a bit now.
      I'm on till three today, then home.
      We ran out of the almond milk again. Delivery's tomorrow.
      My feet are killing me. Only two hours to go, though.
      I'm just grabbing some air before the lunch lot come in.
      Same as usual, really. Coffee, coffee, more coffee.
      I'm thinking of picking up an extra shift on Sunday. Could use the money.
    `),
    J('tech', `
      Just stepped out for a coffee. Back to my desk in a minute.
      Work's fine. Busy. It's always busy.
      I'm working from home tomorrow, thank goodness.
      We've got a release on Thursday, so it's all hands on deck.
      My laptop's been slow all week. IT says it's fine. It's not fine.
      I'm just walking to clear my head. Been staring at a screen all day.
      Not much to tell. Meetings, emails, lunch, more meetings.
    `),
    J('retiree', `
      Just been to the post office. The queue went right out the door.
      I'm going to the chemist, then home for a cup of tea.
      My grandson's coming round on Saturday. I'll do a roast.
      Lovely to get out of the house for a bit.
      The doctor says my blood pressure's better. So that's something.
      I go to the library on Wednesdays. They've got the good chairs.
      Not much happening with me. Same as ever, really.
      The bus was late again. Twenty minutes I waited.
    `),
    J('student', `
      I've got a lecture at two. Should probably head over.
      I'm just going to get some lunch. Something cheap.
      Exams start next month. I'm trying not to think about it.
      My flatmate's having people over tonight, so I'll be at the library.
      Just been to the bank. Not much in it.
      I'm thinking about getting a bike. The bus is so slow.
      Not much going on. Studying, mostly.
      I'm going home for the holidays next week. Can't wait.
    `),
    J('fisher', `
      Wasn't much out there this morning. A few small ones.
      I'm just going to get some more bait.
      The wind's picked up a bit. Might call it a day.
      Got to fix the outboard this week. It's been coughing.
      Off to the market to drop this lot off.
      Tide turns about four. I'll go out again then.
      Quiet day. That's alright, though.
    `),
    J('busker', `
      Just taking a break. My fingers need it.
      Not a bad day so far. Bit of change in the case.
      I'm going to move to the corner by the station in a bit.
      Need to get some new strings. One's about to go.
      It's been quiet. People are in a hurry today.
      I'll play another hour, then head home.
      Morning was good. Afternoons are always slower.
    `),
    J('nurse', `
      I'm on nights this week. Just going to get some shopping in.
      Busy on the ward today. Same as always.
      I'm off for two days now. I'm going to sleep for one of them.
      Just popping out for lunch. Half an hour, if I'm lucky.
      My shift finished an hour ago. Still haven't got home.
      Nothing exciting. Work, home, sleep.
      I'm meeting a friend for coffee before my shift.
    `),
    J('chef', `
      We've got a big booking tonight. Forty covers.
      Just been to pick up some herbs. We ran out.
      I'm on my break. Fifteen minutes and back in.
      Day off tomorrow. I'm not cooking a thing.
      The new menu starts next week. Lot of prep.
      Busy lunch. It's quietened down now.
      I'm heading in for the evening shift.
    `),
    J('courier', `
      Just finished a drop. Waiting for the next one.
      Pretty steady today. Can't complain.
      I'm going to grab a drink and keep going.
      My chain keeps slipping. Need to sort it out.
      Few more hours and I'm done for the day.
      It's quieter in the afternoon. Picks up again at six.
      Lot of orders from the offices today.
    `),
    J('artist', `
      Just been to the art shop. Needed more paint.
      I'm working on a wall over in the docks this week.
      Not much to report. Painting, mostly.
      I've got a deadline on Friday. Bit behind.
      I'm going to meet some friends at the gallery later.
      Just out getting some fresh air. The studio gets stuffy.
      I'm trying to sell a few pieces at the market on Sunday.
    `),
    J('lawyer', `
      Just come out of court. Long morning.
      I've got a client meeting at three, then paperwork.
      Grabbing a sandwich before the afternoon session.
      Busy week. They're all busy weeks.
      I'm hoping to get home before eight tonight.
      Nothing I can talk about, I'm afraid. Confidential.
      Just stretching my legs between meetings.
    `),
    J('founder', `
      I've got a call with an investor in an hour.
      We're hiring at the moment. It's slow going.
      Just been at the co-working place all morning.
      Things are going alright. Could be better.
      I'm getting lunch, then back to it.
      We had a good week, actually. Signed a few people up.
      Lot of emails. Always a lot of emails.
    `),
    J('jogger', `
      Just doing my usual loop. Five kilometres today.
      I'm cooling down. Nearly home.
      Going for a longer one tomorrow.
      Bit stiff today. Didn't stretch enough yesterday.
      I try to get out most days. Before work, usually.
      Nice day for a run, at least.
      I'm doing a ten kilometre race next month. Trying to get ready.
    `),
    J('construction', `
      We're on that site on the corner. Should be done by summer.
      Just on my lunch. Back on at one.
      Long day. I'm up at five tomorrow too.
      We're waiting on a delivery. Can't do much till it comes.
      It's steady work. Can't complain.
      Weather's held, so we got a lot done.
      I'm knocking off at four today.
    `),
    J('unhoused', `
      I'm alright. Getting by.
      Just going to see if the drop-in's open.
      Long night. Didn't sleep much.
      I'll head to the library when it opens.
      Quiet today. People aren't stopping much.
      I'm trying to get a place on the list at the shelter.
      Not much to say, really. Same as yesterday.
    `),
    J('tourist', `
      We're here for four days. This is day two.
      Just been to see the lake. It was lovely.
      We're looking for somewhere to have lunch.
      The hotel's alright. Bit small.
      We're going to try the cable car this afternoon.
      My feet are tired. We've walked all morning.
      We're flying out on Sunday.
    `),
    J('skater', `
      Just heading to the park to meet some friends.
      Not much. Just skating around.
      My board needs new wheels. Saving up.
      I'll probably go home soon. Getting hungry.
      Bit quiet at the park today.
      I was trying a new trick earlier. Didn't land it.
      Just killing time, really.
    `),
    J('preacher', `
      Just resting my voice a little, friend.
      I come here most days. Same spot.
      Been a quiet morning. Few people stopped.
      I'll stay till the light goes, then go home.
      How are you keeping? Alright?
      Not much to tell. Same streets, same sky.
      Nice to have someone stop and say hello.
    `),
    J('mechanic', `
      Just waiting on a part. Should be here this afternoon.
      Busy week at the garage. Lot of brakes.
      Popped out for a sandwich. Back in ten.
      I've got three cars in today. One's a nightmare.
      Not much to say. Fixing cars, as usual.
      I'm closing up at six today.
      Had a quiet morning, so I'm catching up on paperwork.
    `),
    J('influencer', `
      Just filmed a bit for later. Going to edit it tonight.
      I'm meeting someone for a collab at the cafe.
      Not much, just out getting some shots.
      It's been a slow week online, honestly.
      I'm getting a coffee, then heading home.
      I'll probably post something this evening.
      Just walking around looking for good spots.
    `),
    J('security', `
      Just finished my shift. Heading home.
      Quiet night, thankfully.
      I'm on again tomorrow. Twelve hours.
      Not much happens, to be honest. That's how I like it.
      Just getting a bit of fresh air before I go in.
      I'm on the front desk this week.
      Can't complain. It's steady work.
    `),
    J('sailor', `
      Just come off the night shift.
      There's a big ship in tomorrow. It'll be a long one.
      I'm going for breakfast, then bed.
      Quiet on the docks today.
      Had a few days off. Back on Monday.
      Not much to tell. Moving boxes, same as always.
      Lot of overtime this month. Can't say no to it.
    `),
    J('teacher', `
      Just finished for the day. Got marking to do.
      It's half term next week. Can't come soon enough.
      I'm off to buy some supplies for the classroom.
      Busy week. Parents' evening on Thursday.
      I've got a staff meeting later. Always runs over.
      Not much. Teaching, marking, sleeping.
      The kids were alright today, actually.
    `),
    J('gamer', `
      Just getting some food. Then back home.
      Not much. Playing a lot, if I'm honest.
      There's a new game out on Friday. Looking forward to it.
      I was up late last night. Still tired.
      I'm meeting a friend at the arcade later.
      Nothing exciting. Just a normal day.
      Getting some air. My mum made me.
    `),
    J('conspiracy', `
      Just going to the shop. Need batteries.
      I'm keeping an eye on things. Same as always.
      Not much to report today. Quiet. Too quiet.
      I've been reading a lot lately.
      Off to the library. They've got the old newspapers.
      I'm alright. Bit tired. Didn't sleep well.
      Just walking. Good for the head.
    `),
    J('parent', `
      Just dropped the kids off. Got a couple of hours.
      I'm picking them up at half three.
      Going to the supermarket. We're out of everything.
      Not much, just the usual school run.
      They've got a party on Saturday. Need to get a present.
      I'm going to have a coffee while it's quiet.
      Busy week. Swimming, football, the dentist.
    `),
    J('office', `
      Just popped out for lunch. Back in twenty minutes.
      Long day. Few more hours.
      I've got a meeting at three.
      Not much going on. Emails, mostly.
      I'm working from home on Friday.
      Just getting a coffee before my next call.
      Busy month. Year end coming up.
    `),
    J('banker', `
      Just stepped out for some air. Long morning.
      Markets were quiet today.
      I've got a client lunch in half an hour.
      Busy week. Lot of calls.
      I'm hoping to leave on time tonight.
      Not much I can talk about, really.
      Just walking back to the office.
      I've got the morning off tomorrow. Dentist.
    `),
    J('doctor', `
      Just finished a long clinic.
      I'm on call tonight, so I'm grabbing food now.
      Busy at the hospital. Always is.
      I've got a couple of days off after this.
      Just walking to clear my head between shifts.
      Nothing much. Patients, paperwork, coffee.
      I'm going to try to get some sleep this afternoon.
    `),
    J('cabbie', `
      Just on a break. Been driving since six.
      Traffic's been bad all day.
      Quiet morning. Picked up a bit now.
      I'll do a few more hours, then call it a day.
      Car needs a service soon. It's making a noise.
      Just grabbing a coffee and a sit down.
      Not much to tell. Driving, waiting, driving.
      Airport run earlier. That was a good fare.
    `),
    J('bartender', `
      I'm on tonight. Starts at six.
      Just getting some shopping before work.
      Busy last night. Didn't get out till two.
      It'll be quiet tonight. Middle of the week.
      I've got Sunday off. Going to do nothing.
      Not much to say. Pouring drinks, as ever.
      Just picking up some limes for the bar.
      I'm thinking about doing a cocktail course.
    `),
    J('realtor', `
      I've got a viewing at two over in Canal Ring.
      Just showed a flat. I think they liked it.
      Market's been slow this month.
      I'm heading back to the office to do some paperwork.
      I've got three viewings tomorrow.
      Not much, just running around showing houses.
      Just grabbing a coffee between appointments.
      Sold one this morning, actually. Nice feeling.
    `),
    J('plumber', `
      Just finished a job round the corner. Boiler.
      I've got two more today, then home.
      Need to stop at the merchant's for some fittings.
      Busy week. Lot of leaks.
      Not much to tell. Pipes, mostly.
      I'm on call this weekend.
      Just getting some lunch in the van.
      That last one was a quick job, thankfully.
    `),
    J('gardener', `
      Just finished a garden up the road. Hedges and a lawn.
      I've got another one this afternoon.
      Busy time of year for us.
      I'm just loading up the van.
      Not much, just cutting and weeding.
      The ground's dry. Could do with some rain.
      I'm off to the garden centre after this.
      Long day. Back's a bit sore.
    `),
    J('cleaner', `
      Just finished the morning shift.
      I'll go home and sleep for a bit, then back tonight.
      Busy week. They've got inspections.
      Not much, just cleaning. Same as always.
      I've got a new building starting next month.
      Just waiting for my bus.
      My back's bad today. Lot of bending.
      I'm doing an extra shift on Saturday.
    `),
    J('journalist', `
      I'm working on a piece for the weekend.
      Just been to a press conference. Not much said.
      I've got a deadline at five.
      Busy news week. There's always something.
      Just waiting to meet someone for an interview.
      Not much I can share yet.
      I'm going back to the office to write it up.
      Quiet day, which never lasts.
    `),
    J('musician', `
      I've got a rehearsal at seven.
      Just picked up my guitar from the repair shop.
      Gig on Saturday. Small place, but it's something.
      Not much. Practising, teaching a few lessons.
      I'm meeting the band for a drink later.
      Just going to get some food before rehearsal.
      Been working on some new songs.
      Quiet week for gigs, so I'm teaching more.
    `),
    J('dogwalker', `
      Just done the morning walk. Two more groups this afternoon.
      They're tired now. Good.
      I've got a new client starting next week.
      Busy day. Seven dogs so far.
      Not much, just walking. Lots of walking.
      I'm taking this lot back home now.
      This one's new. Still getting to know her.
      Nice day for it, at least.
    `),
    J('retail', `
      I'm on my lunch break. Back at one.
      Busy morning in the shop.
      We've got a delivery coming. That'll be my afternoon.
      I'm off tomorrow. Finally.
      Not much to tell. Folding things, mostly.
      Sale starts next week. It'll be mad.
      Just getting some air. It's stuffy in there.
      I'm on the late shift tomorrow.
    `),
    J('electrician', `
      Just finished rewiring a kitchen up the road.
      I've got a job in an office this afternoon.
      Need to pick up some cable on the way.
      Busy week. Lot of small jobs.
      Not much to tell. Wires and sockets.
      I'm hoping to be done by four.
      Just grabbing a sandwich before the next one.
      Quick job this morning. In and out.
    `),
    J('paramedic_offduty', `
      Day off. Just running some errands.
      I'm back on shift tomorrow morning.
      Long week. Lot of calls.
      Just going to meet a mate for lunch.
      Not much, just trying to rest.
      I'm on nights next week.
      Getting some shopping in while I can.
      Nice to have a quiet day for once.
    `),
    J('gymrat', `
      Just been to the gym. Legs today.
      I'm going to get some food. Starving.
      Rest day tomorrow.
      Not much. Gym, work, sleep.
      I've got a session booked at six.
      Just walking it off a bit.
      I'm trying to get to the gym five times a week.
      Bit sore today. Good sore, though.
    `),
    J('bookseller', `
      Just popped out for a sandwich. Left a note on the door.
      Quiet day in the shop.
      I've got a delivery of books coming this afternoon.
      Not much. Sorting shelves, mostly.
      I'm closing early today. Dentist.
      Sold a few nice old books this morning.
      Just getting some air. It's dusty in there.
      We've got a reading on Thursday evening.
    `),
    J('hairdresser', `
      Just on my break. Fully booked this afternoon.
      Busy day at the salon.
      I've got a wedding party on Saturday. Early start.
      Not much, just cutting hair.
      I'm going to grab a coffee and get back.
      My last client cancelled, so I've got a bit of time.
      Just been to pick up some more colour.
      Long day on my feet.
    `),
    J('pilot', `
      Just landed this morning. I've got two days off.
      I'm flying out again on Thursday.
      Bit tired. Early start today.
      Not much, just resting between trips.
      I'm going to get a proper meal. Airport food gets old.
      Just stretching my legs. Been sitting for hours.
      Quiet flight today. That's the best kind.
      Going home to sleep, mostly.
    `),
    J('accountant', `
      Just taking a quick break from the numbers.
      Busy time of year. Lot of returns.
      I've got a client meeting at two.
      Not much to tell. Spreadsheets, mostly.
      I'm hoping to leave by six today.
      Just getting a sandwich and back to it.
      Month end next week. That'll be busy.
      Quiet morning, actually. Caught up on a few things.
    `),
  ],
  retort: [],
};
