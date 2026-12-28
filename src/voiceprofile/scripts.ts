/** Read aloud once so JARVIS can tell the user's voice from others. About half a minute. */
export const ENROLMENT_PASSAGE =
  'When the morning is quiet I like to open the window and listen for a while. A delivery van goes past, someone laughs across the road, and the kettle starts to grumble in the kitchen. I usually make a plan for the day, change my mind twice, and then do something else entirely. Is that a bad habit? Probably. Still, the useful ideas tend to arrive while I am thinking about something else, so I have stopped arguing with it.';

/** Varied in sound and in tone, because a clone can only copy what it has heard. */
export const SCRIPTS = [
  {
    name: 'Conversational',
    text: 'So I finally tried that little place by the station. Honestly, it was much better than it looks from outside. The soup was hot, the bread was fresh, and nobody rushed us. You should come along next Thursday if you are free. We could walk back by the river afterwards, as long as it does not pour with rain again.',
  },
  {
    name: 'Explaining',
    text: 'Here is how I would approach it. First, write down what you already know, and be strict about the difference between a fact and a guess. Next, choose the smallest question that would change your mind. Then go and answer only that one. It feels slow, but it saves an enormous amount of work later on.',
  },
  {
    name: 'Animated',
    text: 'You will never guess what happened! I was halfway through the exam, completely calm, when the fire alarm went off. Forty of us ended up on the grass, in the cold, trying very hard not to discuss question three. Did we get extra time? We did not! I still laugh about it, although I certainly was not laughing then.',
  },
] as const;

export const TEST_LINE = 'Good evening. Everything is in order, and I have two things for you whenever you are ready.';
