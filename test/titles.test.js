const test = require('node:test');
const assert = require('node:assert/strict');
const { withoutEdition } = require('../src/server/titles');
require('./helpers');
const { titlesOf } = require('../src/server/images');

test('the edition is taken out of a title, and nothing else', () => {
  const cases = {
    'New Slang - 2021 Remaster': 'New Slang',
    'Where Is My Mind? - 2007 Remaster': 'Where Is My Mind?',
    'Come Together - Remastered 2009': 'Come Together',
    'Heroes (2017 Remaster)': 'Heroes',
    'Africa - Remastered': 'Africa',
    Remastered: 'Remastered',
    'Break It Off - Bonus': 'Break It Off - Bonus',
    'Stars + Yves': 'Stars + Yves',
  };
  for (const [title, plain] of Object.entries(cases)) assert.equal(withoutEdition(title), plain);
});

test('a cover is looked for with every way of writing the title', () => {
  assert.ok(titlesOf('New Slang - 2021 Remaster').includes('New Slang'));
  assert.ok(titlesOf('Break It Off - Bonus').includes('Break It Off'));
  assert.ok(titlesOf('tinkerbell is overrated feat. PinkPantheress').includes('tinkerbell is overrated'));
  assert.ok(titlesOf('Traviesa (feat. Eladio Carrion)').includes('Traviesa'));
  assert.ok(titlesOf('Deslocado (Ao Vivo)').includes('Deslocado'));
  assert.deepEqual(titlesOf('(What)'), ['(What)']);
  assert.deepEqual(titlesOf('Pinky'), ['Pinky']);
});
