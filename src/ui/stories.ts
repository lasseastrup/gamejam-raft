// The recipients' postcards (docs/GAME-DESIGN.md §7): each bear on the river tells a small story over a few cards, in
// their own words, one card each run that brings them a package whole (the rule: POSTCARDS in sim/rules/post.ts). This
// is content, not rules: the sim only says who wrote back (RunSummary.postcards), and ui/postcards.ts keeps the place
// in each story on the save. The names match RECIPIENTS in sim/rules/post.ts (a test holds them to it). The stories
// cross now and then (a feud over a hedge, a ferry ride to the sea), but each reads on its own, in any order of runs.
import type { Motif } from './art.ts';

export interface Postcard {
  /** What the card says: two or three short sentences. */
  text: string;
  /** How it is signed. */
  from: string;
}

export interface Story {
  /** As in RECIPIENTS: the name a contract carries. */
  recipient: string;
  /** Where they live, for the card's postmark. */
  home: string;
  /** Who they are, in a few words, for the collection before a card has come. */
  about: string;
  /** Their stamp, on each card and in the collection: the plant they are named for, in its colour. */
  stamp: { motif: Motif; colour: string };
  cards: readonly Postcard[];
}

export const STORIES: readonly Story[] = [
  {
    recipient: 'Granny Bramble',
    home: 'Bramble Hollow',
    about: 'makes jam, and opinions',
    stamp: { motif: 'berry', colour: '#7b3f73' },
    cards: [
      { text: 'Every jar came whole, thank you, dear. The brambles are fat this year, though Thistle next door says the ones on her side of the fence are hers. We\'ll see about that.', from: 'Love, Granny Bramble' },
      { text: 'I\'ve entered my blackberry jam at the river fair. So has Thistle, of course. I told her mine has a secret, and now she can\'t sleep for wondering.', from: 'Granny B.' },
      { text: 'Thistle won the ribbon, and her jam set like a dream. I\'d know: it was my lemon trick. I\'m not cross, only a little cross.', from: 'Granny Bramble' },
      { text: 'The hedge grew clean over the fence, so Thistle and I picked it together. She talks less than I\'d feared, and I talk more than she\'d feared.', from: 'Love, Granny' },
      { text: 'This year we\'re putting up one jam between us, Bramble and Thistle. We\'ve been arguing for a week about whose name goes first on the label.', from: 'Granny Bramble (and Thistle)' },
    ],
  },
  {
    recipient: 'Old Burdock',
    home: 'Burr Hill',
    about: 'has never seen the sea',
    stamp: { motif: 'leaf', colour: '#5f7a37' },
    cards: [
      { text: 'Sixty years on this hill and I\'ve never once been down to the harbour. They say the sea is big. So\'s my porch.', from: 'Old Burdock' },
      { text: 'I drew the sea from what folk tell me: blue, flat, a fish in one corner. Is it anything like that?', from: 'Burdock' },
      { text: 'Bought a hat for travelling. Haven\'t travelled yet, but the hat\'s ready, and it\'s a very good hat.', from: 'Old Burdock' },
      { text: 'Birch took me down on the ferry and I saw it at last. It\'s bigger than my porch. I sat on the pier till my tea went cold and didn\'t mind a bit.', from: 'Old Burdock, well travelled' },
    ],
  },
  {
    recipient: 'Auntie Clover',
    home: 'Clover Bank',
    about: 'plants whatever the post brings',
    stamp: { motif: 'clover', colour: '#3a8a58' },
    cards: [
      { text: 'The seeds came safe and dry! I\'ve planted them in a row by the step and sung to them. Nothing yet, but they look like good listeners.', from: 'Auntie Clover' },
      { text: 'Something green! Two leaves, very small and very pleased with themselves. I\'ve told the slugs it isn\'t for them.', from: 'Auntie C.' },
      { text: 'They\'re taller than me now, and I\'m a tall bear. Nobody on the river can tell me what they are.', from: 'Auntie Clover' },
      { text: 'Sunflowers! Twelve of them, all facing downriver as if they\'re waiting for you. The finches come to them for breakfast.', from: 'Auntie Clover' },
      { text: 'I\'ve saved the seeds in little paper twists. Take some on with you: every cabin on the river ought to have a sunflower watching for the post.', from: 'Love, Auntie Clover' },
    ],
  },
  {
    recipient: 'Mr Fennel',
    home: 'Fennel Reach',
    about: 'collects stamps, very seriously',
    stamp: { motif: 'sprig', colour: '#2f7f7e' },
    cards: [
      { text: 'Your parcel bore a one-cent river stamp. I have eleven of those. Still, a twelfth is always welcome, and I thank you.', from: 'Yours, Mr Fennel' },
      { text: 'I am looking for the blue heron stamp, the one printed upside down. Only three were ever made. Do keep your eyes open on your travels.', from: 'Mr Fennel' },
      { text: 'A clue! An upside-down heron was posted on this very river, long ago. I have written to every cabin to ask, so you may find your raft rather full of my letters.', from: 'Mr Fennel, apologetically' },
      { text: 'Found it! It was on a letter I wrote to my mother when I was a cub. She kept every one, in a tin under the stairs.', from: 'Mr Fennel, very happy' },
    ],
  },
  {
    recipient: 'the Hazel twins',
    home: 'Hazel Copse',
    about: 'two cubs who want your job',
    stamp: { motif: 'leaf', colour: '#8c6528' },
    cards: [
      { text: 'We saw you go by on your raft! We are going to be posties too. We have a hat each and a bag, and we share the bag.', from: 'Fil and Bert Hazel' },
      { text: 'We built a raft out of a door and a washtub. It floated for nearly a minute. Mum says we can\'t have the door again.', from: 'the Hazel twins' },
      { text: 'Raft number two floats! We posted a letter across the pond. It said HELLO and it was only a bit wet.', from: 'Fil & Bert' },
      { text: 'Birch the ferryman lets us help pull the ferry now. He says we pull in two different directions. We say that\'s teamwork.', from: 'the Hazel twins (both of us)' },
    ],
  },
  {
    recipient: 'Mrs Heather',
    home: 'Heather Rise',
    about: 'leads the river choir',
    stamp: { motif: 'flower', colour: '#8a5aa6' },
    cards: [
      { text: 'The music came! Our choir has four voices and Mr Fennel, who hums. We practise on the jetty, where the river keeps time for us.', from: 'Mrs Heather' },
      { text: 'The frogs have joined in, uninvited and a little flat. We are calling it a duet.', from: 'Mrs Heather' },
      { text: 'We sang at the landing on Saturday, and the whole river stopped to listen. Well, the ferry did. Do stop and hear us next time you\'re passing.', from: 'With love, Mrs Heather' },
    ],
  },
  {
    recipient: 'Captain Juniper',
    home: 'Juniper Point',
    about: 'is nearly done building a boat',
    stamp: { motif: 'berry', colour: '#2f5f8f' },
    cards: [
      { text: 'My boat, the Juniper Belle, is coming along nicely. She lacks only a mast, a rudder and most of her bottom.', from: 'Capt. Juniper' },
      { text: 'The hull is done! She leaks only a little, which I\'m told is still rather a lot. I\'ve bought a bigger bucket.', from: 'Captain Juniper' },
      { text: 'Painted her blue with a yellow stripe. I named her twice, for luck, and once more because I liked the sound of it.', from: 'Capt. J.' },
      { text: 'Launched her this morning, and she floats! So do I, mostly. We are both very proud.', from: 'Captain Juniper' },
      { text: 'Sailed the Belle all the way down to the harbour. If a blue boat ever waves at your raft, that\'s me waving.', from: 'Captain Juniper, of the Juniper Belle' },
    ],
  },
  {
    recipient: 'Little Marigold',
    home: 'Marigold Lane',
    about: 'has a snail called Biscuit',
    stamp: { motif: 'flower', colour: '#d0702a' },
    cards: [
      { text: 'Thank you for the parcel. I am five and three quarters. I have a snail now and his name is Biscuit.', from: 'Marigold' },
      { text: 'I am teaching Biscuit to carry letters. He is very slow but very careful, like you.', from: 'Marigold (and Biscuit)' },
      { text: 'Biscuit carried a letter all the way to the gate! It took four days. It said HELLO.', from: 'Marigold' },
      { text: 'When I grow up, Biscuit and I will deliver the post like you. We will be the slowest ones, but nothing will ever get wet.', from: 'Love from Marigold and Biscuit' },
    ],
  },
  {
    recipient: 'Uncle Nettle',
    home: 'Nettle Bend',
    about: 'is knitting to keep calm',
    stamp: { motif: 'leaf', colour: '#4b7a3d' },
    cards: [
      { text: 'Doctor Willow says I\'m too grumpy and ought to take up knitting. So I have. Grumpily.', from: 'Uncle Nettle' },
      { text: 'The scarf is now as long as my jetty. Nobody told me how to stop, so I haven\'t.', from: 'Uncle Nettle' },
      { text: 'Wrapped the scarf round the whole cabin to keep the draught out. The cabin looks very cosy. So, I\'m told, do I.', from: 'Nettle' },
      { text: 'Cut the scarf up and sent a piece to everyone on the river, and there was enough for all. Yours is waiting at the jetty.', from: 'Your Uncle Nettle, less grumpy' },
    ],
  },
  {
    recipient: 'Rowan the miller',
    home: 'Rowan Mill',
    about: 'grinds the river\'s flour',
    stamp: { motif: 'berry', colour: '#c24a35' },
    cards: [
      { text: 'The mill wheel has stopped turning. Something upstream is holding back the water, and I mean to find out what.', from: 'Rowan, the miller' },
      { text: 'It\'s beavers: a whole family, with a dam and very good manners. They will not move.', from: 'Rowan' },
      { text: 'We\'ve struck a deal. I grind their acorns, and they let a little water through. The wheel turns again, slow and steady.', from: 'Rowan the miller' },
      { text: 'Best flour in years, and the beavers say it\'s the finest acorn meal they\'ve ever had. There\'s a loaf at the mill with your name on it.', from: 'Rowan (and the beavers)' },
    ],
  },
  {
    recipient: 'Sorrel and Tansy',
    home: 'Tansy Corner',
    about: 'are new to the river',
    stamp: { motif: 'flower', colour: '#b3831a' },
    cards: [
      { text: 'We\'ve moved into the little cabin on the corner. Tansy wants a red door. Sorrel wants a green one.', from: 'Sorrel and Tansy' },
      { text: 'We painted the door half red and half green. Granny Bramble says it looks like a radish. We like radishes.', from: 'S. and T.' },
      { text: 'Big news: a cub is on the way, due when the ice goes out. We\'ve already started arguing about names.', from: 'Sorrel and Tansy' },
      { text: 'She\'s here! We\'ve called her Pippin, and her first word was "post". We think she means you.', from: 'Sorrel, Tansy and little Pippin' },
    ],
  },
  {
    recipient: 'Widow Thistle',
    home: 'Thistledown',
    about: 'keeps a tidy garden and a sharp tongue',
    stamp: { motif: 'flower', colour: '#6c4a90' },
    cards: [
      { text: 'Thank you for the post. Kindly tell the bear next door that her hedge is in my garden again.', from: 'Widow Thistle' },
      { text: 'I won the jam ribbon at the fair. I shan\'t say how. Bramble keeps looking at my lemons.', from: 'Widow Thistle' },
      { text: 'Bramble sent a jar over with no note. It was very good. I am not telling her that, and nor are you.', from: 'Thistle' },
      { text: 'We picked the hedge together. It took all day, and she talked the whole time. I did not mind it half as much as I meant to.', from: 'Thistle, of Thistledown' },
    ],
  },
  {
    recipient: 'Doctor Willow',
    home: 'Willow Ford',
    about: 'mends whoever comes to the door',
    stamp: { motif: 'leaf', colour: '#4f8a78' },
    cards: [
      { text: 'A heron came to the clinic with a sore wing. A very rude patient: he ate my lunch and bit my hat.', from: 'Dr Willow' },
      { text: 'The heron is mending. He eats more fish than I can catch, and stands on one leg in my kitchen, watching me cook.', from: 'Doctor Willow' },
      { text: 'He flew today, once round the clinic, then landed on the roof and stayed there all evening. I believe that was a thank you.', from: 'Dr Willow' },
      { text: 'He\'s back on the river now, keeping an eye on swimmers. If a heron ever carries you back to your raft, tell him I said hello.', from: 'Doctor Willow' },
    ],
  },
  {
    recipient: 'Alder the smith',
    home: 'Alder Forge',
    about: 'makes nails, and secretly other things',
    stamp: { motif: 'leaf', colour: '#7a4b30' },
    cards: [
      { text: 'Nails, hinges and hooks: that\'s all anyone wants from a smith. So I made a fish out of an old spoon, for no reason at all.', from: 'Alder, the smith' },
      { text: 'Put the fish on my roof as a weathervane. It points upriver whatever the wind does, and now everyone wants one.', from: 'Alder' },
      { text: 'I\'ve made a bell for the harbour, big as a barrel. When you hear it ring as you come in, that\'s me saying well done.', from: 'Alder the smith' },
    ],
  },
  {
    recipient: 'Birch the ferryman',
    home: 'Birch Ferry',
    about: 'has pulled the ferry for forty years',
    stamp: { motif: 'sprig', colour: '#3a7896' },
    cards: [
      { text: 'Forty years I\'ve pulled this ferry across. The rope\'s older than most of my passengers, and grumpier.', from: 'Birch, ferryman' },
      { text: 'The new rope came, and it smells of tar and faraway places. Crossed six times today just for the pleasure of it.', from: 'Birch' },
      { text: 'Took Old Burdock down to the harbour to see the sea. He went quiet for a long while. So did I, truth be told.', from: 'Birch' },
      { text: 'I\'ll hand the ferry on one day. The Hazel twins are keen, if they can ever learn to pull the same way.', from: 'Birch the ferryman' },
    ],
  },
  {
    recipient: 'Cousin Sage',
    home: 'Sage Hill',
    about: 'is writing a guide to the river',
    stamp: { motif: 'sprig', colour: '#6a8564' },
    cards: [
      { text: 'I\'m writing a guidebook to the river. Chapter one: Water. It is wet, and it goes downhill.', from: 'Your cousin Sage' },
      { text: 'Chapter four: Rocks, which you should avoid. Chapter five: Rocks you didn\'t see, which you should avoid as well.', from: 'Cousin Sage' },
      { text: 'The book is finished, and everyone says it\'s very short. I say the river is long and they should get out on it. There\'s a chapter about you.', from: 'Sage' },
    ],
  },
];

/** A recipient's story, or undefined for a name with none (one the save kept from a newer build). */
export function storyOf(recipient: string): Story | undefined {
  return STORIES.find((s) => s.recipient === recipient);
}
