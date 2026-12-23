// Shared gesture-map interpreter; embedded verbatim in both avatar frames.
const GestureRules = (() => {
  const word = value => String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  function compile(value, poses) {
    if (!Array.isArray(value) || value.length > 32) throw Error('Expected an array of up to 32 rules');
    const entries = new Map();
    for (const rule of value) {
      if (!rule || typeof rule !== 'object' || Object.keys(rule).sort().join(',') !== 'name,words') throw Error('Each rule needs only name and words');
      if (!poses.includes(rule.name)) throw Error('Unknown pose: ' + rule.name);
      if (typeof rule.words !== 'string' || rule.words.length > 512 || !/^[a-z]+(?:\|[a-z]+)*$/.test(rule.words)) throw Error('Use lowercase whole words separated by |');
      for (const cue of rule.words.split('|')) if (!entries.has(cue)) entries.set(cue, rule.name);
    }
    return input => entries.get(word(input));
  }
  const defaults = {
  "bounce": [
    {
      "name": "think",
      "words": "hmm|hmmm|think|wonder|guess"
    },
    {
      "name": "delight",
      "words": "whoa|wow|woah|yay"
    },
    {
      "name": "thumbsup",
      "words": "great|perfect|nice|awesome"
    },
    {
      "name": "point",
      "words": "every|everything|all|always|never"
    },
    {
      "name": "up",
      "words": "idea|remember|evidence|important"
    },
    {
      "name": "side",
      "words": "there|see|over"
    },
    {
      "name": "left",
      "words": "dots|trail|behind"
    },
    {
      "name": "push",
      "words": "push|poke|nudge|boop"
    },
    {
      "name": "dribble",
      "words": "dribble|basketball"
    },
    {
      "name": "smile",
      "words": "happy|glad|fun|love|laugh"
    },
    {
      "name": "hop",
      "words": "hop|jump"
    },
    {
      "name": "look",
      "words": "look|watch"
    }
  ],
  "bailey": [
    {
      "name": "raise",
      "words": "hi|hello|hey|question|questions|goodbye|bye"
    },
    {
      "name": "hips",
      "words": "ready|sure|proud|strong|dam|dams"
    },
    {
      "name": "wide",
      "words": "everything|everyone|connected|whole|world|huge|amazing|welcome"
    },
    {
      "name": "hop",
      "words": "hop|jump"
    },
    {
      "name": "smile",
      "words": "happy|glad|laugh"
    }
  ]
};
  return { compile, defaults };
})();
