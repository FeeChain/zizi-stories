'use strict';
/* Which of the two apps this is. This file is the Hong Kong app (Gemini, stories in Hong Kong);
   android/build.py --edition gz writes the Guangzhou app's own copy into its APK (Qwen, stories in
   Guangzhou). Same code, different app id, so neither app ever installs over the other. */
const ZEdition = {id: 'hk', name: '字字故事'};
if (typeof module !== 'undefined') module.exports = ZEdition;
