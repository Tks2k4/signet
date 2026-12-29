# Changelog

## [0.1.18](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.17...registry-cli-v0.1.18) (2026-12-29)


### Features

* **time-aware:** add GC job execution history and replanning ([bccc0a2](https://github.com/therandomsecurityguy/signet/commit/bccc0a2ddff4a1ab612eb5fa6e990ef0eb7553fa))
* **time-aware:** add GC job execution history and replanning ([a0ad169](https://github.com/therandomsecurityguy/signet/commit/a0ad169b02576a6cf6f8125048649d1d78376556))
* **time-aware:** add GC reclamation approval read parity ([2c04b24](https://github.com/therandomsecurityguy/signet/commit/2c04b248012d510a273256b2dff8365ed6d38660))
* **time-aware:** add GC reclamation approval read parity ([cbd13a9](https://github.com/therandomsecurityguy/signet/commit/cbd13a9a7756c553078158325fbcf88f14cbcd5c))
* **time-aware:** add GC reclamation read parity ([406f0e6](https://github.com/therandomsecurityguy/signet/commit/406f0e6a2a9f5769ec81651800bde8651b9e2c53))
* **time-aware:** add GC reclamation read parity ([cbd4797](https://github.com/therandomsecurityguy/signet/commit/cbd479730a69323ec2c96f4f5ad51dbad3e15b86))
* **time-aware:** add mutable ref pointer history ([96abd15](https://github.com/therandomsecurityguy/signet/commit/96abd154bafad813ca3045c40a56603bab08815e))
* **time-aware:** add mutable ref pointer history ([78108de](https://github.com/therandomsecurityguy/signet/commit/78108de271fa99ae553655b10464bd8099cc985b))
* **time-aware:** add workspace lifecycle transitions and history ([2e31cd9](https://github.com/therandomsecurityguy/signet/commit/2e31cd932cbda0c1babfac0d2650cffd3699780d))
* **time-aware:** add workspace lifecycle transitions and history ([2ad8742](https://github.com/therandomsecurityguy/signet/commit/2ad8742126a71285852c2a565dbc118e26e7f524))
* **tuf:** add bounded client update orchestration ([6a5065a](https://github.com/therandomsecurityguy/signet/commit/6a5065a20fcbc4204cbd7c27d5cbaeb4fd31a640))
* **tuf:** add bounded client update orchestration ([044ccbf](https://github.com/therandomsecurityguy/signet/commit/044ccbf4f99955c69e56d4059d11087e5075ecc7))


### Bug Fixes

* **time-aware:** guard ref moves with CAS and repair baselines ([4533fcc](https://github.com/therandomsecurityguy/signet/commit/4533fcc3fb7e7f5f55955ca8296d431c920b5560))
* **time-aware:** harden GC execution recovery and history validation ([d0bb4a5](https://github.com/therandomsecurityguy/signet/commit/d0bb4a551a78127a94b6d1a4a9171f017155bba1))
* **time-aware:** harden workspace lifecycle replay and surface parity ([041e74f](https://github.com/therandomsecurityguy/signet/commit/041e74faa7f0507b5f34737286e1671afa4f970f))
* **tuf:** tighten update prevalidation and docs ([ca1f9f5](https://github.com/therandomsecurityguy/signet/commit/ca1f9f570580a9862348276cebe3ef7e5983015b))

## [0.1.17](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.16...registry-cli-v0.1.17) (2026-12-27)


### Features

* add read-only webhook delivery inspection to SDKs and CLI ([e758cd3](https://github.com/therandomsecurityguy/signet/commit/e758cd3214c86d9c78175ddd22bb5d8c2c6551ae))
* add read-only webhook delivery inspection to SDKs and CLI ([eccf60e](https://github.com/therandomsecurityguy/signet/commit/eccf60e38b74add174d037e01d02e2933c183e1c))
* expose policy simulation across read surfaces ([4632dd7](https://github.com/therandomsecurityguy/signet/commit/4632dd7635af74314f28377630a4c15ea08f43b7))
* **ontology:** assess deprecated validation reports ([9220ba5](https://github.com/therandomsecurityguy/signet/commit/9220ba5df4c9963014facb44f4398c1c88d6ed27))
* **ontology:** assess deprecated validation reports ([1f54693](https://github.com/therandomsecurityguy/signet/commit/1f54693cadfbe8ce5ec9065a5b3935adcd0b128c))
* **ontology:** assess registry-shape published reports ([5070391](https://github.com/therandomsecurityguy/signet/commit/5070391839b6cc63921fb69db776cbaa641ec231))
* **ontology:** assess registry-shape published reports ([21a00d9](https://github.com/therandomsecurityguy/signet/commit/21a00d916dc072972a41e91b0e04a9b1a02d80f3))
* **recertify:** add opt-in automatic recertification jobs ([f436722](https://github.com/therandomsecurityguy/signet/commit/f4367228e9eb65c832242539690c5f09ec7424c4))
* **recertify:** add opt-in automatic recertification jobs ([a31c91f](https://github.com/therandomsecurityguy/signet/commit/a31c91fcea3db3401a752efedfd92bba9f3a7836))
* **revalidation:** add ontology-impact-targeted jobs ([77818a4](https://github.com/therandomsecurityguy/signet/commit/77818a471ba5a91ad9b49e54afd9041ca4e4ea7c))
* **revalidation:** add ontology-impact-targeted jobs ([6832bd1](https://github.com/therandomsecurityguy/signet/commit/6832bd14e1378dfd032940d5e049baaabae79406))
* **time-aware:** add manifest and GC job detail reads ([ade07ac](https://github.com/therandomsecurityguy/signet/commit/ade07ac2c93432f87848783bad5707f07554ae41))
* **time-aware:** add manifest and GC job detail reads ([68a168f](https://github.com/therandomsecurityguy/signet/commit/68a168f08d111b0d22bd54cb583711b9a3461605))
* **time-aware:** add pointer temporal metadata ([daec5d7](https://github.com/therandomsecurityguy/signet/commit/daec5d7bdeecfef14a714a94a8d9b8e6ccb85338))
* **time-aware:** add pointer temporal metadata ([3782a53](https://github.com/therandomsecurityguy/signet/commit/3782a5376eec8c07d42cbfc50614c9089a5d7a9b))
* **transparency:** analyze historical checkpoint chains ([8cc4cad](https://github.com/therandomsecurityguy/signet/commit/8cc4cad9048e0b56b61ba5c3943b0799d4a44a12))
* **transparency:** analyze historical checkpoint chains ([ea613e8](https://github.com/therandomsecurityguy/signet/commit/ea613e8189629c79e7682cec6b81884e9388627f))
* **tuf:** add authenticated client-state custody ([0c21f96](https://github.com/therandomsecurityguy/signet/commit/0c21f96d64d276f86571721bc2ac39599bff85d7))
* **tuf:** add authenticated client-state custody ([06fdc50](https://github.com/therandomsecurityguy/signet/commit/06fdc50075d6d2fdee4b3c364ca22e1d7ef3eadb))
* **tuf:** add bounded client refresh across root rotation ([782e0e5](https://github.com/therandomsecurityguy/signet/commit/782e0e58b07b24b57ad34b0d5ed92b96f809b7e7))
* **tuf:** add bounded installed target pruning ([c8d691c](https://github.com/therandomsecurityguy/signet/commit/c8d691c965f12ed49606d8053c27e241bf3ba89d))
* **tuf:** add bounded installed target scan ([6e29ad7](https://github.com/therandomsecurityguy/signet/commit/6e29ad7f3a0f66d5b6fd257fa36b72ab4a279673))
* **tuf:** add bounded installed target verification ([b687598](https://github.com/therandomsecurityguy/signet/commit/b6875986917f21709bc54b794276bff2463a5200))
* **tuf:** add bounded local client state persistence ([7d43789](https://github.com/therandomsecurityguy/signet/commit/7d437894ea69ecbb37901347dd81a94d788e8c34))
* **tuf:** add bounded mirrors metadata role ([d2868e3](https://github.com/therandomsecurityguy/signet/commit/d2868e389abe627296c2ae4d64b53bdbad1d0ce3))
* **tuf:** add bounded mirrors metadata role ([d794868](https://github.com/therandomsecurityguy/signet/commit/d79486848e8419dd3d004c489119b0a1fd36f313))
* **tuf:** add bounded multi-target fetch and directory install ([007ed3a](https://github.com/therandomsecurityguy/signet/commit/007ed3a219684c77e239c6ceee67ed06729dc526))
* **tuf:** add bounded target install inventory ([2c520a1](https://github.com/therandomsecurityguy/signet/commit/2c520a18afb048c0e1f0d0f46bc3efe26eb12ba9))
* **tuf:** add bounded verified root updates ([0e39222](https://github.com/therandomsecurityguy/signet/commit/0e3922250bd262630b744ef1a2f5b2d2950dae81))
* **tuf:** add CLI remote client-state custody ([5ad5422](https://github.com/therandomsecurityguy/signet/commit/5ad54220a2c7a1df509e39676698bed5fed7b1c4))
* **tuf:** add CLI remote client-state custody ([c5f7cac](https://github.com/therandomsecurityguy/signet/commit/c5f7cac5d3a937c3d0125ffab80446c5aee22c7b))
* **tuf:** add explicit unrecorded entry pruning ([6f435ee](https://github.com/therandomsecurityguy/signet/commit/6f435ee16e6859a530d91f9fa7441b12e4e85158))
* **tuf:** add explicit unrecorded target pruning ([d1e0ecb](https://github.com/therandomsecurityguy/signet/commit/d1e0ecbdb898a374933c26ef78c76e69af908406))
* **tuf:** add recursive directory and special-file prune flags ([1d0f071](https://github.com/therandomsecurityguy/signet/commit/1d0f071c0cc61ec7aa410e086015c398e8c5e987))
* **tuf:** bounded client refresh across root rotation ([014fa23](https://github.com/therandomsecurityguy/signet/commit/014fa23d91e3ae71945ca6e4ece17946d84cf9a1))
* **tuf:** bounded installed target pruning ([d1b3136](https://github.com/therandomsecurityguy/signet/commit/d1b3136bcc83976ce070b90838f4c8b3db8d5e5d))
* **tuf:** bounded installed target reconciliation scan ([bd3e942](https://github.com/therandomsecurityguy/signet/commit/bd3e942365040bdab23ea80435b416c1f912f04b))
* **tuf:** bounded installed target verification ([74f20c6](https://github.com/therandomsecurityguy/signet/commit/74f20c6a90729fa29efa5ef52a0497a10ed3afb1))
* **tuf:** bounded local client state persistence ([6d93d34](https://github.com/therandomsecurityguy/signet/commit/6d93d34dd36afdc04a0e59d7234b68ecf600f283))
* **tuf:** bounded multi-target fetch and directory install ([574dc2d](https://github.com/therandomsecurityguy/signet/commit/574dc2d7621e3ca7f9bd5c571ff821a71f8bfea1))
* **tuf:** bounded target install inventory ([9ce299b](https://github.com/therandomsecurityguy/signet/commit/9ce299bcf5d8215d00a8c70fecacfb25a00e41ad))
* **tuf:** bounded verified root updates ([2226308](https://github.com/therandomsecurityguy/signet/commit/222630851290871d138c37cc085087085877abe2))
* **tuf:** enforce PQC-required thresholds ([692ba14](https://github.com/therandomsecurityguy/signet/commit/692ba148da46d6cb401954417f3f4aafb82c6d93))
* **tuf:** enforce PQC-required thresholds ([e5d27bc](https://github.com/therandomsecurityguy/signet/commit/e5d27bcfefeaa14ee62e860d49cf572fa76f8bd8))
* **tuf:** explicit unrecorded entry pruning ([a31f92a](https://github.com/therandomsecurityguy/signet/commit/a31f92ad33c3861484ac4ffe973935742668ef53))
* **tuf:** explicit unrecorded target pruning ([1fc8d7e](https://github.com/therandomsecurityguy/signet/commit/1fc8d7ee04cf2da537501b9745f286a6074e4184))
* **tuf:** fetch bounded mirror resources ([0ad7161](https://github.com/therandomsecurityguy/signet/commit/0ad7161e0cf9e8f80855575fba3a7665157bbdec))
* **tuf:** fetch bounded mirror resources ([9abdaff](https://github.com/therandomsecurityguy/signet/commit/9abdaffecd80af8fa6bb095cda8c2e4b6120073f))
* **tuf:** fetch verified targets ([ea2feb1](https://github.com/therandomsecurityguy/signet/commit/ea2feb10e76bb8128ff6d97b484e287733d7ed34))
* **tuf:** fetch verified targets ([0ae5e76](https://github.com/therandomsecurityguy/signet/commit/0ae5e7650e2d283ce90685666f55e683e36d0728))
* **tuf:** recursive directory and special-file prune flags ([b25bfaf](https://github.com/therandomsecurityguy/signet/commit/b25bfaf2888c3a573d54553a8e117e8d1bbbb238))
* **tuf:** require PQC thresholds by default ([25c8cd9](https://github.com/therandomsecurityguy/signet/commit/25c8cd991ca2e087f948948bef52a19634efd06d))
* **tuf:** require PQC thresholds by default ([8f82d1a](https://github.com/therandomsecurityguy/signet/commit/8f82d1ab3ccea4007f03570e228e8bb6b6660bff))
* **tuf:** select offline mirror candidates ([2210091](https://github.com/therandomsecurityguy/signet/commit/221009112295060ada291e3e961e4a5e628c5934))
* **tuf:** select offline mirror candidates ([c154d39](https://github.com/therandomsecurityguy/signet/commit/c154d39ffa6d4aed2652d33c8b39b80d42a3ae4c))
* **tuf:** support consistent snapshots and bounded delegated targets ([9c61116](https://github.com/therandomsecurityguy/signet/commit/9c611168c2dc2f829d997a3ffd0ab61a4e10cafc))
* **tuf:** support consistent snapshots and bounded delegated targets ([dcd670e](https://github.com/therandomsecurityguy/signet/commit/dcd670eedc1ecb4864306b2486411543293ded54))
* **tuf:** support ECDSA P-384 metadata keys ([296ab8c](https://github.com/therandomsecurityguy/signet/commit/296ab8ce4af0657add215c3788347a808fb6c7a2))
* **tuf:** support ECDSA P-384 metadata keys ([c018c24](https://github.com/therandomsecurityguy/signet/commit/c018c24ce0c05428c3f55993b6a863fb35ef0518))
* **tuf:** support ML-DSA-65 metadata keys ([8556a0c](https://github.com/therandomsecurityguy/signet/commit/8556a0cdf06f3f015d7b2961d9bd6bb7e275c788))
* **tuf:** support ML-DSA-65 metadata keys ([d38923d](https://github.com/therandomsecurityguy/signet/commit/d38923da739193899dd1cb05dc981269aca78a2a))
* **tuf:** sync verified metadata bundles ([6f95cf4](https://github.com/therandomsecurityguy/signet/commit/6f95cf4ad1e0108dfbcd0cbd40525bd10da688a8))
* **tuf:** sync verified metadata bundles ([dd98999](https://github.com/therandomsecurityguy/signet/commit/dd9899911283d717e41dc53387f467ea2e2820ad))
* **tuf:** traverse multi-root refresh mirrors chain ([af115b7](https://github.com/therandomsecurityguy/signet/commit/af115b774fc43ffb0c8e05914c8f9dd8ab983326))
* **tuf:** traverse multi-root refresh mirrors chain ([6d459d8](https://github.com/therandomsecurityguy/signet/commit/6d459d836fd8499bd36ba264327029c2ae75551e))
* **tuf:** verify mirrors metadata offline ([c5e9607](https://github.com/therandomsecurityguy/signet/commit/c5e960723fe41ae61dce075c60c47f66bccbc14e))
* **tuf:** verify mirrors metadata offline ([25000b7](https://github.com/therandomsecurityguy/signet/commit/25000b730708945e3c3834e835c19bd985e1f7e1))
* **tuf:** verify offline previous delegated role progression ([7b224f5](https://github.com/therandomsecurityguy/signet/commit/7b224f5789dc06b5c266f12da1981215575b3ba2))
* **tuf:** verify offline previous delegated role progression ([1591bcc](https://github.com/therandomsecurityguy/signet/commit/1591bcc7a0ca9a3bd75c948212109a029500e5f6))
* **tuf:** verify persisted client state against pinned root ([0ca8146](https://github.com/therandomsecurityguy/signet/commit/0ca81461c7d2f3106a59a65d6c1d46ac6fd23204))
* **tuf:** verify persisted client state against pinned root ([081aab3](https://github.com/therandomsecurityguy/signet/commit/081aab305d6d9663232240c75c3eef28de2d902b))
* **tuf:** verify snapshot and timestamp metadata offline ([a5974cf](https://github.com/therandomsecurityguy/signet/commit/a5974cffd04d7f2ced4f003ad0287891224c5cc6))
* **tuf:** verify snapshot and timestamp metadata offline ([c3712b6](https://github.com/therandomsecurityguy/signet/commit/c3712b6bebc607c2a7b4b45f24d53002accceac6))


### Bug Fixes

* **cli:** sanitize TUF fetch log serialization for CodeQL ([8e4c4f7](https://github.com/therandomsecurityguy/signet/commit/8e4c4f769344dd9ac61243668a9eb9ed3937e6ce))
* **cli:** use CodeQL-safe redaction helper for TUF fetch summary ([cc6df49](https://github.com/therandomsecurityguy/signet/commit/cc6df4942d7b750d0d426309e8a31732a6452818))

## [0.1.16](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.15...registry-cli-v0.1.16) (2026-12-21)


### Features

* add offline TUF metadata verifier commands ([d41e49d](https://github.com/therandomsecurityguy/signet/commit/d41e49dcb011c68b85d9135a814b26bd6b95fcba))
* add offline TUF metadata verifier commands ([e2a59bb](https://github.com/therandomsecurityguy/signet/commit/e2a59bbf5923871cddb529c002ba0a2a332a7f65))
* add operator CLI attention inbox command ([0b6967d](https://github.com/therandomsecurityguy/signet/commit/0b6967d957ebc85d88fe3cb81e1e4cc1ca0ab8ff))
* add operator CLI attention inbox command ([3413a0d](https://github.com/therandomsecurityguy/signet/commit/3413a0d878669d6c14b4c8d3f25a6af9459021d8))
* add read-only MCP TUF inspection tools ([76e210e](https://github.com/therandomsecurityguy/signet/commit/76e210e1019eff4302eff7527fb8f5dcf7a2c28c))
* add read-only MCP TUF inspection tools ([953aa82](https://github.com/therandomsecurityguy/signet/commit/953aa82adca8639a51b328863b0d0039d95eda48))
* add read-only ontology governance CLI reads ([2f214ce](https://github.com/therandomsecurityguy/signet/commit/2f214cec2a272a3faabc0b15b87683d8f6e18a57))
* add read-only ontology governance CLI reads ([6f412b3](https://github.com/therandomsecurityguy/signet/commit/6f412b35787b9d1ff8887f0089fb7ce638654563))
* add read-only TUF SDK and CLI inspection surfaces ([10ccb07](https://github.com/therandomsecurityguy/signet/commit/10ccb07c1ce5af63cef0f756a6e8b56fb3153a37))
* add read-only TUF SDK and CLI inspection surfaces ([c2c29b3](https://github.com/therandomsecurityguy/signet/commit/c2c29b3a6a180e23b0a1b9985b92b388038ff200))
* add TUF snapshot and timestamp metadata roles ([1ed55d4](https://github.com/therandomsecurityguy/signet/commit/1ed55d40e7b429442cc9ceecc851b768c2aaaab4))
* add TUF snapshot and timestamp metadata roles ([95a6ec2](https://github.com/therandomsecurityguy/signet/commit/95a6ec22eb46056c77dd4dd3902950b56e537c35))
* advisory ontology drift analysis ([cce42b7](https://github.com/therandomsecurityguy/signet/commit/cce42b710070c7ab79269a8e6eb76352a8b2533d))
* expose advisory records across read surfaces ([e3235ce](https://github.com/therandomsecurityguy/signet/commit/e3235cebc186314064a6aeecdf5045402a39e0f2))
* expose advisory records across read surfaces ([2d13827](https://github.com/therandomsecurityguy/signet/commit/2d13827d81fc6b7c6c9730ce5339ea3052d3bf9b))
* expose artifact retention across read surfaces ([e82ab44](https://github.com/therandomsecurityguy/signet/commit/e82ab44f97a39817718fcbe63afe9925c0588416))
* expose artifact retention across read surfaces ([8d17b03](https://github.com/therandomsecurityguy/signet/commit/8d17b03bc060e058bbed22f8ad7332e99c8bdb86))
* expose de facto vocabulary reads across surfaces ([19fe2e5](https://github.com/therandomsecurityguy/signet/commit/19fe2e5c75f4527bd9a200f72b06fc082e87b5b2))
* expose de facto vocabulary reads across surfaces ([cd4a5f4](https://github.com/therandomsecurityguy/signet/commit/cd4a5f4e2f60bf201d5dbe1228eb5d8f99fc3012))
* expose governance event feed across read surfaces ([f9b4194](https://github.com/therandomsecurityguy/signet/commit/f9b4194f289b0f14f997596a165fb89134aaf56e))
* expose governance event feed across read surfaces ([24b7446](https://github.com/therandomsecurityguy/signet/commit/24b74464fa2aea3b6289dc7f2a7c5d0b8d863d26))
* expose governance log state, proofs, and replay across surfaces ([a64db90](https://github.com/therandomsecurityguy/signet/commit/a64db9027a20659386d1be3adf24ddf751a804d6))
* expose governance log state, proofs, and replay across surfaces ([17c8ad5](https://github.com/therandomsecurityguy/signet/commit/17c8ad528e64b190c89f21c8f7f6c70487045e91))
* expose governance transparency comparison across read surfaces ([3f17ee5](https://github.com/therandomsecurityguy/signet/commit/3f17ee5bbf6c2c5e44c9e2db12d2993977f72357))
* expose governance transparency comparison across read surfaces ([bd5db42](https://github.com/therandomsecurityguy/signet/commit/bd5db42dfed608e7f7039f33be3fd6f0acc2fc06))
* expose graph subgraph across read surfaces ([d45fc39](https://github.com/therandomsecurityguy/signet/commit/d45fc39113bd5d895b4b48bffb1bfd23f480d90d))
* expose graph subgraph across read surfaces ([11276b2](https://github.com/therandomsecurityguy/signet/commit/11276b2dfa8e25d4e7fc54f9cc9a1a6142d16721))
* expose lifecycle task lineage across MCP and CLI ([a630075](https://github.com/therandomsecurityguy/signet/commit/a630075b42d43e7868401d0cee5abae53ccdf24f))
* expose lifecycle task lineage across MCP and CLI ([4699ce0](https://github.com/therandomsecurityguy/signet/commit/4699ce04fe69557b208b5952a1804fdcd8c17e37))
* expose pending human-review queue across read surfaces ([412e3ce](https://github.com/therandomsecurityguy/signet/commit/412e3ce99c9ecd10a61996776d8b6ec40d030eba))
* expose pending human-review queue across read surfaces ([f1c2128](https://github.com/therandomsecurityguy/signet/commit/f1c21285bedb2d127bafd9773cfa0b84c618e851))
* expose policy and ontology packages across read surfaces ([7e0060e](https://github.com/therandomsecurityguy/signet/commit/7e0060e59c5f16aa435cd4ad845d1f13aeefb068))
* expose policy and ontology packages across read surfaces ([f2a94bf](https://github.com/therandomsecurityguy/signet/commit/f2a94bf52b0bdccfdcd66ef5862c1a49a0f795b9))
* expose publish and certify gate hints across read surfaces ([e7e9d14](https://github.com/therandomsecurityguy/signet/commit/e7e9d1413b6efe29f4f80f7ef8632581791052d6))
* expose publish and certify gate hints across read surfaces ([4a98d6e](https://github.com/therandomsecurityguy/signet/commit/4a98d6e592e524c98e8460cae41e9a457c5e5f37))
* expose recertification and revalidation reads across surfaces ([b482aa0](https://github.com/therandomsecurityguy/signet/commit/b482aa09b58e1a109a644df0130e920af0ce7bef))
* expose recertification and revalidation reads across surfaces ([bf93eb8](https://github.com/therandomsecurityguy/signet/commit/bf93eb81685272c75a1fa4494530cd6ca814d9b3))
* expose skill and agent version history across read surfaces ([dfa6737](https://github.com/therandomsecurityguy/signet/commit/dfa67371f5088451de124864ab96e0e75da00f90))
* expose skill and agent version history across read surfaces ([29a96df](https://github.com/therandomsecurityguy/signet/commit/29a96df2ca95c446c5bac92a541c25e94aff7752))
* expose time-aware navigation and planning reads ([18d1714](https://github.com/therandomsecurityguy/signet/commit/18d1714d06ff660adcd7b8d97899201029776207))
* expose time-aware navigation and planning reads ([b4054b7](https://github.com/therandomsecurityguy/signet/commit/b4054b747d70789b865967583d683cdd2b90a7ee))
* expose transparency log inspection across MCP and CLI ([0659f13](https://github.com/therandomsecurityguy/signet/commit/0659f1324cbe8a57489f38c982e28dbe869b384e))
* expose transparency log inspection across MCP and CLI ([150a804](https://github.com/therandomsecurityguy/signet/commit/150a80416ecef9a48c127f2787dfc625b1fe4dc3))
* expose trust-root posture across read surfaces ([8e19860](https://github.com/therandomsecurityguy/signet/commit/8e198600d0e6d98ac3c0b2cafb5abccc8860d07c))
* expose trust-root posture across read surfaces ([488ae79](https://github.com/therandomsecurityguy/signet/commit/488ae7994d52536ed98ff57795d41a434e75e781))
* expose trusted public keys across read surfaces ([966bbab](https://github.com/therandomsecurityguy/signet/commit/966bbab2b834566070329190cf23eb073ed21987))
* expose trusted public keys across read surfaces ([c44fe46](https://github.com/therandomsecurityguy/signet/commit/c44fe46c94659a14fa2b7d0316d5bf807024a4dc))
* expose TUF target content via MCP ([e8cc56d](https://github.com/therandomsecurityguy/signet/commit/e8cc56d7f79b605b2c61d93b589562ae9c21f6c9))
* expose TUF target content via MCP ([2c1f741](https://github.com/therandomsecurityguy/signet/commit/2c1f741fcd3e050f833b63d5f0edc404676de0f8))
* expose usage signals and reliability feedback reads ([740f633](https://github.com/therandomsecurityguy/signet/commit/740f6337493ad1a4951ae803e04964946b76589e))
* expose usage signals and reliability feedback reads ([8a5b042](https://github.com/therandomsecurityguy/signet/commit/8a5b042227002ac6b9d6015b0bd0920d5d27e9a7))
* expose witness coverage across read surfaces ([cea80b1](https://github.com/therandomsecurityguy/signet/commit/cea80b1ea20726b799fda650748f22dc3a5a118a))
* expose witness coverage across read surfaces ([8529869](https://github.com/therandomsecurityguy/signet/commit/8529869337882bc7bcbd70ac4637c8901cb76c13))
* require governance tools in MCP surface checks ([32f1521](https://github.com/therandomsecurityguy/signet/commit/32f1521b5b148be14a85e94ccfbf5ae8f156c63f))
* require governance tools in MCP surface checks ([0114a91](https://github.com/therandomsecurityguy/signet/commit/0114a91d912aa089aeda305ba459c70cb80744ce))
* reuse verified artifacts in pull via conditional GET ([9f59af3](https://github.com/therandomsecurityguy/signet/commit/9f59af3f35a02e760746d22e53ba5cc7c5b6cf9b))
* reuse verified artifacts in pull via conditional GET ([f18b7db](https://github.com/therandomsecurityguy/signet/commit/f18b7db269888b7f7b0d44f26716b2df22cc0576))
* seed ontology and policy packages from bootstrap manifests ([a7a9c74](https://github.com/therandomsecurityguy/signet/commit/a7a9c74ffd282d5b890ebe09f22d0fa9097939ea))
* seed ontology and policy packages from bootstrap manifests ([52e10f6](https://github.com/therandomsecurityguy/signet/commit/52e10f6930351302dd3998c0b0c642315a86c012))
* support registry_shape ontology recertification impact ([11fb4eb](https://github.com/therandomsecurityguy/signet/commit/11fb4eb86508d76ef38df2820317d31f37a3b7cc))
* support registry_shape ontology recertification impact ([3831c65](https://github.com/therandomsecurityguy/signet/commit/3831c6582845b2fd93db3f5830b1bf2d6723a656))
* verify TUF snapshot and timestamp chains offline ([1e8fa20](https://github.com/therandomsecurityguy/signet/commit/1e8fa203d4499bb689cfa32da0a6165e4a7e30d0))
* verify TUF snapshot and timestamp chains offline ([1dceda5](https://github.com/therandomsecurityguy/signet/commit/1dceda522527e636787f5af6222f0ebb47600cea))


### Bug Fixes

* patch semver ReDoS advisory ([6673d7d](https://github.com/therandomsecurityguy/signet/commit/6673d7de263ed7843b36c510b1d2c59c89270d83))

## [0.1.15](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.14...registry-cli-v0.1.15) (2026-12-15)


### Features

* **registry:** keyless provenance signatures via prepare-then-attach ([2836f5e](https://github.com/therandomsecurityguy/signet/commit/2836f5e637a2157edef1536f78124aefe5fcd6d6))
* **registry:** keyless provenance signatures via prepare-then-attach ([f734181](https://github.com/therandomsecurityguy/signet/commit/f73418169a7b09d01112c3b5441c6c7a8363ce8d))


### Bug Fixes

* **cli:** fetch signing bytes without the credential in sign provenance-keyless ([4c3e2ba](https://github.com/therandomsecurityguy/signet/commit/4c3e2bab3e47fe13e8def1eea91aebcee10706f8))
* **cli:** hold the sign provenance-keyless credential inside the API client ([d2c195d](https://github.com/therandomsecurityguy/signet/commit/d2c195de95b0d326e50bfacf33890fe056479bb3))
* **cli:** print no attach-response content in sign provenance-keyless ([41dc7a2](https://github.com/therandomsecurityguy/signet/commit/41dc7a2ee76634c44f6f8ac8f0de0b7e256d05f9))
* **cli:** sign provenance-keyless prints no credential-fetched values ([509d606](https://github.com/therandomsecurityguy/signet/commit/509d606d2840947f8d71e2a77c5e03cc1e123264))
* **cli:** whitelist sign provenance-keyless output fields ([8afae1f](https://github.com/therandomsecurityguy/signet/commit/8afae1f34ca1af179b76a0159a0061bcbe8b21ac))

## [0.1.13](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.12...registry-cli-v0.1.13) (2026-12-09)


### Features

* **security:** ML-DSA-65 (FIPS 204) PQC signatures across all four verifiers ([343d696](https://github.com/therandomsecurityguy/signet/commit/343d696131c46e66247861ad23ba93288f511464))
* **security:** operator ML-DSA-65 signing + PQC posture docs ([20d156f](https://github.com/therandomsecurityguy/signet/commit/20d156f5f8a8c3bf693e157deafce99e8a6cb14d))
* **security:** PQC-native publication signatures (ML-DSA-65) + require_pqc_signature gate ([d3ae137](https://github.com/therandomsecurityguy/signet/commit/d3ae13756f176dfa23ad2c58f6e9cc245cf2368a))
* **security:** shared verification conformance corpus across all four verifiers ([ebd003f](https://github.com/therandomsecurityguy/signet/commit/ebd003f60ed0723c01fa457902dc885a1b586708))
* **security:** shared verification conformance corpus across all four verifiers ([f93ed08](https://github.com/therandomsecurityguy/signet/commit/f93ed0855924bbfcf72e0bad842f858a4a33f7f5))

## [0.1.12](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.11...registry-cli-v0.1.12) (2026-11-30)


### Features

* **cli:** seed-manifest connectors + stream-processor authoring recipe (WS42 follow-up) ([9bbb533](https://github.com/therandomsecurityguy/signet/commit/9bbb53364c71a4323f62153159b6a5f6cee5f755))
* **cli:** seed-manifest connectors + stream-processor authoring recipe (WS42 follow-up) ([35b4b05](https://github.com/therandomsecurityguy/signet/commit/35b4b0552cf65035c2bff8f0baf4d724c7a3a176))

## [0.1.11](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.10...registry-cli-v0.1.11) (2026-11-29)


### Features

* **demo:** content-pipeline skill pack + operational walkthrough (WS41) ([d6bb1d4](https://github.com/therandomsecurityguy/signet/commit/d6bb1d4cb8caa913e05f29980134de0e04be29dd))
* **demo:** content-pipeline skill pack + operational walkthrough (WS41) ([202ff6c](https://github.com/therandomsecurityguy/signet/commit/202ff6cd18d61a5d18c2a0bcbf257cfac292c2d2))

## [0.1.10](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.9...registry-cli-v0.1.10) (2026-11-27)


### Features

* **pull:** registry-operator pull materializes verified bytes + manifest ([92ebd8a](https://github.com/therandomsecurityguy/signet/commit/92ebd8a6dda31899a49344e174225f9232e507c6))
* **pull:** registry-operator pull materializes verified bytes + manifest ([3605d09](https://github.com/therandomsecurityguy/signet/commit/3605d09ed5032fdb0434bf9a835acafbcc2b68d6))

## [0.1.9](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.8...registry-cli-v0.1.9) (2026-11-26)


### Features

* **lock:** signet.lock pins with a fail-closed verify lock doctor ([e277c1a](https://github.com/therandomsecurityguy/signet/commit/e277c1aa72a0b5004a387fdd6da40797750f33ba))
* **lock:** signet.lock pins with a fail-closed verify lock doctor ([8d8aaff](https://github.com/therandomsecurityguy/signet/commit/8d8aaff68fee4e60b869d4f4edc34d2000439e14))


### Bug Fixes

* **lock:** drop credential plumbing from lock/verify-lock ([916c684](https://github.com/therandomsecurityguy/signet/commit/916c6843d8e8f75bc703ae2b0eba3a127252b7ee))

## [0.1.8](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.7...registry-cli-v0.1.8) (2026-11-25)


### Features

* **bootstrap:** apply tags and capability claims from seed manifests ([9b29e0b](https://github.com/therandomsecurityguy/signet/commit/9b29e0b49d9ade107d7eb95bde267e4a1ff159ac))
* **bootstrap:** apply tags and capability claims from seed manifests ([b60ed05](https://github.com/therandomsecurityguy/signet/commit/b60ed058f64272316e028fc34e46959bd75a6ec4))

## [0.1.7](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.6...registry-cli-v0.1.7) (2026-11-21)


### Features

* **registry:** fail-closed gossip provenance (attachment, source evidence, verified relay chains) ([362fd6e](https://github.com/therandomsecurityguy/signet/commit/362fd6ea3c29c9fbae3e5d7e30f2936275d3a6ae))


### Bug Fixes

* **registry-cli:** seed a direct gossip event (relay claims are now verified) ([2d41cd8](https://github.com/therandomsecurityguy/signet/commit/2d41cd8cab62de263c424ba752a0f6147b9cd7a2))

## [0.1.6](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.5...registry-cli-v0.1.6) (2026-11-19)


### Features

* **registry:** transparency-dev spec signed-note verification (PR A) ([df21075](https://github.com/therandomsecurityguy/signet/commit/df2107512c58d957828fff3f4fc28d21e8599e5d))
* **registry:** transparency-dev spec signed-note verification (PR A) ([bb3f809](https://github.com/therandomsecurityguy/signet/commit/bb3f809e9808b6480d95017cf11b9d3cd6566e92))

## [0.1.5](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.4...registry-cli-v0.1.5) (2026-11-17)


### Features

* **registry:** signed validation reports + evidence transparency docs (PR B) ([983ebc9](https://github.com/therandomsecurityguy/signet/commit/983ebc9ef27f6246198c9828db70d36aa3198ed4))
* **registry:** signed validation reports + evidence transparency docs (PR B) ([e2e746e](https://github.com/therandomsecurityguy/signet/commit/e2e746ee017bdd7f19a7268050743611af10bf71))


### Bug Fixes

* **cli:** enforce trusted-key status + validity window before using key pems ([c888ae9](https://github.com/therandomsecurityguy/signet/commit/c888ae947c73ba5438cccd206d3b0d661813d648))

## [0.1.4](https://github.com/therandomsecurityguy/signet/compare/registry-cli-v0.1.3...registry-cli-v0.1.4) (2026-11-16)


### Features

* **registry:** detached provenance signatures with valid/invalid/stale verdicts ([164f282](https://github.com/therandomsecurityguy/signet/commit/164f282e2f565a0d89c306a2b03507a3cc95526d))
* **registry:** detached provenance signatures with valid/invalid/stale verdicts (PR 2/3) ([1bd5759](https://github.com/therandomsecurityguy/signet/commit/1bd5759557b181878cf26fa3eac5d2c06a8b1681))


### Bug Fixes

* **cli:** drop redundant catch assignments flagged by no-useless-assignment ([91ce26f](https://github.com/therandomsecurityguy/signet/commit/91ce26f35ece8587918d62109154c4c5fde97831))
