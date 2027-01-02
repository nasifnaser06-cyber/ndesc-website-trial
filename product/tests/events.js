// Two made-up events that share nothing. If either one needs a change in the code, the product is not finished.
const link = id => 'https://script.google.com/macros/s/' + id + '/exec';
exports.robotics = {
  event: { 'Registration open': 'TRUE', 'Test mode': 'FALSE', 'Event name': 'Dhaka Robo Cup 2027', 'Tagline': 'Inter-university robotics contest', 'Organiser': 'Example Robotics Society', 'Dates': '12 and 13 March 2027', 'Venue': 'Example University, Dhaka',
    'On the day': 'Bring your university ID.\nRobots are checked at Gate 2 from 8 am.', 'ID prefix': 'ROBO', 'Main colour': '#FFC400', 'bKash number': '01700000000', 'Reply-to email': 'robo@example.com', 'Web app link': link('AKfycbTESTrobotics0000000000') },
  passes: [['Line follower', 'One robot, one table', '1500', 'Team', '5', '2', '', 'TRUE'], ['Workshop', 'Saturday workshop seat', '৩০০', 'Person', '1', '', '2027-01-20', 'TRUE'], ['Quiz', 'Quiz round', '100', 'Person', '3', '', '', 'TRUE'], ['Old pass', '', '50', 'Person', '1', '', '', 'FALSE']],
  questions: [['University', 'Text', '', 'TRUE', '', 'TRUE', ''], ['Robot name', 'Text', '', 'TRUE', 'Line follower', 'TRUE', ''], ['T-shirt size', 'Choice', 'S, M, L, XL', 'TRUE', 'Workshop, Quiz', 'FALSE', 'Shirts are given out on day one']],
};
exports.concert = {
  event: { 'Registration open': 'TRUE', 'Test mode': 'FALSE', 'Event name': 'বৈশাখী সন্ধ্যা', 'Organiser': 'Example Cultural Club', 'Dates': '14 April 2027, 6 pm', 'Venue': 'Example Hall, Chattogram', 'ID prefix': 'BOI', 'Main colour': '#7A1F3D', 'Reply-to email': 'hello@example.org', 'Web app link': link('AKfycbTESTconcert00000000000') },
  passes: [['Free entry', 'Standing', '0', 'Person', '1', '', '', 'TRUE']],
  questions: [['Guardian mobile', 'Phone', '', 'FALSE', '', 'FALSE', ''], ['How many people are coming with you?', 'Number', '', 'TRUE', '', 'TRUE', ''], ['Need a wheelchair space?', 'Yes or no', '', 'TRUE', '', 'FALSE', '']],
};
