# Changelog

## [0.1.31](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.30...registry-sdk-v0.1.31) (2026-12-29)


### Features

* **time-aware:** add approval quorum policies and backend validation pack ([8bcbcc6](https://github.com/therandomsecurityguy/signet/commit/8bcbcc67b2c16583930ee724f4e532e21898658a))
* **time-aware:** add approval quorum policies and backend validation pack ([36b3846](https://github.com/therandomsecurityguy/signet/commit/36b384689e68fb1a768d72132dc5b5ec302642c7))
* **time-aware:** add expiry-driven workspace lifecycle transitions ([8989a44](https://github.com/therandomsecurityguy/signet/commit/8989a441d9d615ed46bd4fe086699e5b44960d98))
* **time-aware:** add expiry-driven workspace lifecycle transitions ([7e2a0b8](https://github.com/therandomsecurityguy/signet/commit/7e2a0b898fa895c38bd9109014463cf472473490))
* **time-aware:** add GC job execution history and replanning ([bccc0a2](https://github.com/therandomsecurityguy/signet/commit/bccc0a2ddff4a1ab612eb5fa6e990ef0eb7553fa))
* **time-aware:** add GC job execution history and replanning ([a0ad169](https://github.com/therandomsecurityguy/signet/commit/a0ad169b02576a6cf6f8125048649d1d78376556))
* **time-aware:** add GC reclamation approval read parity ([2c04b24](https://github.com/therandomsecurityguy/signet/commit/2c04b248012d510a273256b2dff8365ed6d38660))
* **time-aware:** add GC reclamation approval read parity ([cbd13a9](https://github.com/therandomsecurityguy/signet/commit/cbd13a9a7756c553078158325fbcf88f14cbcd5c))
* **time-aware:** add GC reclamation read parity ([406f0e6](https://github.com/therandomsecurityguy/signet/commit/406f0e6a2a9f5769ec81651800bde8651b9e2c53))
* **time-aware:** add GC reclamation read parity ([cbd4797](https://github.com/therandomsecurityguy/signet/commit/cbd479730a69323ec2c96f4f5ad51dbad3e15b86))
* **time-aware:** add governed physical GC reclamation ([26ecd53](https://github.com/therandomsecurityguy/signet/commit/26ecd535764db518f2507612d6f5e10eb59bf8fd))
* **time-aware:** add governed physical GC reclamation ([3f10087](https://github.com/therandomsecurityguy/signet/commit/3f100871a03d56085472ceff65ba71020fa19f8d))
* **time-aware:** add manifest-first authoring writes ([238ce23](https://github.com/therandomsecurityguy/signet/commit/238ce233f76ba81d6b2f191e8c892f9c921a20c5))
* **time-aware:** add manifest-first authoring writes ([da912a2](https://github.com/therandomsecurityguy/signet/commit/da912a2c9043422b0ba3d0dde5e49b9f04281c93))
* **time-aware:** add mutable ref pointer history ([96abd15](https://github.com/therandomsecurityguy/signet/commit/96abd154bafad813ca3045c40a56603bab08815e))
* **time-aware:** add mutable ref pointer history ([78108de](https://github.com/therandomsecurityguy/signet/commit/78108de271fa99ae553655b10464bd8099cc985b))
* **time-aware:** add two-person GC reclamation approvals ([61230ba](https://github.com/therandomsecurityguy/signet/commit/61230ba1e389a0c746d81795c9416f224142a524))
* **time-aware:** add two-person GC reclamation approvals ([7abbede](https://github.com/therandomsecurityguy/signet/commit/7abbede4195c828f4101a6d1e81048b5c4770504))
* **time-aware:** add workspace lifecycle transitions and history ([2e31cd9](https://github.com/therandomsecurityguy/signet/commit/2e31cd932cbda0c1babfac0d2650cffd3699780d))
* **time-aware:** add workspace lifecycle transitions and history ([2ad8742](https://github.com/therandomsecurityguy/signet/commit/2ad8742126a71285852c2a565dbc118e26e7f524))
* **time-aware:** finish GC reclamation governance ([fc080f7](https://github.com/therandomsecurityguy/signet/commit/fc080f768c40c6e29482046f85230a30538a83b0))
* **time-aware:** finish GC reclamation governance ([84d3a56](https://github.com/therandomsecurityguy/signet/commit/84d3a563459f2176b3b258680e5879b32925ff3c))
* **tuf:** add bounded client update orchestration ([6a5065a](https://github.com/therandomsecurityguy/signet/commit/6a5065a20fcbc4204cbd7c27d5cbaeb4fd31a640))
* **tuf:** add bounded client update orchestration ([044ccbf](https://github.com/therandomsecurityguy/signet/commit/044ccbf4f99955c69e56d4059d11087e5075ecc7))


### Bug Fixes

* **time-aware:** guard ref moves with CAS and repair baselines ([4533fcc](https://github.com/therandomsecurityguy/signet/commit/4533fcc3fb7e7f5f55955ca8296d431c920b5560))
* **time-aware:** harden GC execution recovery and history validation ([d0bb4a5](https://github.com/therandomsecurityguy/signet/commit/d0bb4a551a78127a94b6d1a4a9171f017155bba1))
* **time-aware:** tighten GC job identity, parser, and projection edge cases ([45a6209](https://github.com/therandomsecurityguy/signet/commit/45a620979bc6264a27d7e801679d614b42004e39))
* **tuf:** tighten update prevalidation and docs ([ca1f9f5](https://github.com/therandomsecurityguy/signet/commit/ca1f9f570580a9862348276cebe3ef7e5983015b))

## [0.1.30](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.29...registry-sdk-v0.1.30) (2026-12-27)


### Features

* add read-only webhook delivery inspection to SDKs and CLI ([e758cd3](https://github.com/therandomsecurityguy/signet/commit/e758cd3214c86d9c78175ddd22bb5d8c2c6551ae))
* add read-only webhook delivery inspection to SDKs and CLI ([eccf60e](https://github.com/therandomsecurityguy/signet/commit/eccf60e38b74add174d037e01d02e2933c183e1c))
* expose policy simulation across read surfaces ([4632dd7](https://github.com/therandomsecurityguy/signet/commit/4632dd7635af74314f28377630a4c15ea08f43b7))
* **ontology:** assess deprecated validation reports ([9220ba5](https://github.com/therandomsecurityguy/signet/commit/9220ba5df4c9963014facb44f4398c1c88d6ed27))
* **ontology:** assess deprecated validation reports ([1f54693](https://github.com/therandomsecurityguy/signet/commit/1f54693cadfbe8ce5ec9065a5b3935adcd0b128c))
* **ontology:** assess registry-shape published reports ([5070391](https://github.com/therandomsecurityguy/signet/commit/5070391839b6cc63921fb69db776cbaa641ec231))
* **ontology:** assess registry-shape published reports ([21a00d9](https://github.com/therandomsecurityguy/signet/commit/21a00d916dc072972a41e91b0e04a9b1a02d80f3))
* **ontology:** auto-create ontology-impact jobs on current declaration ([5b68d65](https://github.com/therandomsecurityguy/signet/commit/5b68d652674a6843fa21534466b1caa4c5104547))
* **ontology:** auto-create ontology-impact jobs on current declaration ([1c753b4](https://github.com/therandomsecurityguy/signet/commit/1c753b4ea215f4be66d55a7b35e09c1defdf6b82))
* **recertify:** add opt-in automatic recertification jobs ([f436722](https://github.com/therandomsecurityguy/signet/commit/f4367228e9eb65c832242539690c5f09ec7424c4))
* **recertify:** add opt-in automatic recertification jobs ([a31c91f](https://github.com/therandomsecurityguy/signet/commit/a31c91fcea3db3401a752efedfd92bba9f3a7836))
* **revalidation:** add ontology-impact-targeted jobs ([77818a4](https://github.com/therandomsecurityguy/signet/commit/77818a471ba5a91ad9b49e54afd9041ca4e4ea7c))
* **revalidation:** add ontology-impact-targeted jobs ([6832bd1](https://github.com/therandomsecurityguy/signet/commit/6832bd14e1378dfd032940d5e049baaabae79406))
* **revalidation:** drain planned automatic ontology-impact jobs ([c028160](https://github.com/therandomsecurityguy/signet/commit/c02816021f48841fe98ca3113319e49f0fcc5dc4))
* **revalidation:** drain planned automatic ontology-impact jobs ([3466f00](https://github.com/therandomsecurityguy/signet/commit/3466f002e6b737196e9db01d02e546addbf7c9de))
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
* **tuf:** add bounded installed target verification ([b687598](https://github.com/therandomsecurityguy/signet/commit/b6875986917f21709bc54b794276bff2463a5200))
* **tuf:** add bounded local client state persistence ([7d43789](https://github.com/therandomsecurityguy/signet/commit/7d437894ea69ecbb37901347dd81a94d788e8c34))
* **tuf:** add bounded mirrors metadata role ([d2868e3](https://github.com/therandomsecurityguy/signet/commit/d2868e389abe627296c2ae4d64b53bdbad1d0ce3))
* **tuf:** add bounded mirrors metadata role ([d794868](https://github.com/therandomsecurityguy/signet/commit/d79486848e8419dd3d004c489119b0a1fd36f313))
* **tuf:** add bounded multi-target fetch and directory install ([007ed3a](https://github.com/therandomsecurityguy/signet/commit/007ed3a219684c77e239c6ceee67ed06729dc526))
* **tuf:** add bounded target install inventory ([2c520a1](https://github.com/therandomsecurityguy/signet/commit/2c520a18afb048c0e1f0d0f46bc3efe26eb12ba9))
* **tuf:** add bounded verified root updates ([0e39222](https://github.com/therandomsecurityguy/signet/commit/0e3922250bd262630b744ef1a2f5b2d2950dae81))
* **tuf:** auto-revoke removed target publications ([02d641e](https://github.com/therandomsecurityguy/signet/commit/02d641ebc76d13b00de99b827bc3218447cfc95b))
* **tuf:** auto-revoke removed target publications ([008175d](https://github.com/therandomsecurityguy/signet/commit/008175dfd7cb2a9765a9b858a15f5258a1d8c574))
* **tuf:** bounded client refresh across root rotation ([014fa23](https://github.com/therandomsecurityguy/signet/commit/014fa23d91e3ae71945ca6e4ece17946d84cf9a1))
* **tuf:** bounded installed target pruning ([d1b3136](https://github.com/therandomsecurityguy/signet/commit/d1b3136bcc83976ce070b90838f4c8b3db8d5e5d))
* **tuf:** bounded installed target verification ([74f20c6](https://github.com/therandomsecurityguy/signet/commit/74f20c6a90729fa29efa5ef52a0497a10ed3afb1))
* **tuf:** bounded local client state persistence ([6d93d34](https://github.com/therandomsecurityguy/signet/commit/6d93d34dd36afdc04a0e59d7234b68ecf600f283))
* **tuf:** bounded multi-target fetch and directory install ([574dc2d](https://github.com/therandomsecurityguy/signet/commit/574dc2d7621e3ca7f9bd5c571ff821a71f8bfea1))
* **tuf:** bounded target install inventory ([9ce299b](https://github.com/therandomsecurityguy/signet/commit/9ce299bcf5d8215d00a8c70fecacfb25a00e41ad))
* **tuf:** bounded verified root updates ([2226308](https://github.com/therandomsecurityguy/signet/commit/222630851290871d138c37cc085087085877abe2))
* **tuf:** enforce PQC-required thresholds ([692ba14](https://github.com/therandomsecurityguy/signet/commit/692ba148da46d6cb401954417f3f4aafb82c6d93))
* **tuf:** enforce PQC-required thresholds ([e5d27bc](https://github.com/therandomsecurityguy/signet/commit/e5d27bcfefeaa14ee62e860d49cf572fa76f8bd8))
* **tuf:** fetch bounded mirror resources ([0ad7161](https://github.com/therandomsecurityguy/signet/commit/0ad7161e0cf9e8f80855575fba3a7665157bbdec))
* **tuf:** fetch bounded mirror resources ([9abdaff](https://github.com/therandomsecurityguy/signet/commit/9abdaffecd80af8fa6bb095cda8c2e4b6120073f))
* **tuf:** fetch verified targets ([ea2feb1](https://github.com/therandomsecurityguy/signet/commit/ea2feb10e76bb8128ff6d97b484e287733d7ed34))
* **tuf:** fetch verified targets ([0ae5e76](https://github.com/therandomsecurityguy/signet/commit/0ae5e7650e2d283ce90685666f55e683e36d0728))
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

* **tuf:** harden revocation durability and reachability ([a86aefa](https://github.com/therandomsecurityguy/signet/commit/a86aefaaff5d3ac503a467d6d8dbbbbb2a07fde1))
* **tuf:** harden target-removal revocation ([8e87f2e](https://github.com/therandomsecurityguy/signet/commit/8e87f2e7abba218a2f0722892116617e6e7182cf))

## [0.1.29](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.28...registry-sdk-v0.1.29) (2026-12-21)


### Features

* add advisory ontology drift analysis ([2ddefd7](https://github.com/therandomsecurityguy/signet/commit/2ddefd7e2a195762d10203326aceb819b5be0f16))
* add advisory ontology recertification impact ([dac51ae](https://github.com/therandomsecurityguy/signet/commit/dac51ae89440b15fc414205174415e1f9ccdec1e))
* add advisory ontology recertification impact ([f5f0c84](https://github.com/therandomsecurityguy/signet/commit/f5f0c844d51d3d375c4709d7ebe374ae3ec1594f))
* add artifact ETag and conditional GET ([a42d050](https://github.com/therandomsecurityguy/signet/commit/a42d050ab0ec5363c6bfbded4cda728efe7fa3ac))
* add artifact ETag and conditional GET ([ce4edd0](https://github.com/therandomsecurityguy/signet/commit/ce4edd03d5acc0d89f802483f08bdbb7e8119255))
* add deprecated lifecycle to ontology impact ([3574671](https://github.com/therandomsecurityguy/signet/commit/357467107d72d29bf8db740d1b8197d598db85fc))
* add deprecated lifecycle to ontology impact ([04201d7](https://github.com/therandomsecurityguy/signet/commit/04201d790cc733509008b7e71e297286bfe3abc3))
* add explicit target preflight to published impact ([1b0a989](https://github.com/therandomsecurityguy/signet/commit/1b0a9897c7d09ad34f223fc257de959f9d4f405d))
* add explicit target preflight to published impact ([f3bf000](https://github.com/therandomsecurityguy/signet/commit/f3bf0001dfb7005b2600295abeca3c867d2d868e))
* add immutable ontology supersession lineage ([fcbaa85](https://github.com/therandomsecurityguy/signet/commit/fcbaa853cd8972e34a69cad976483fb633eed6b7))
* add ontology governance reads to TS and Python SDKs ([6c77c1e](https://github.com/therandomsecurityguy/signet/commit/6c77c1eead77ce948251b7f54769c6878d3db2a2))
* add ontology governance reads to TS and Python SDKs ([e010e3f](https://github.com/therandomsecurityguy/signet/commit/e010e3fc302a4bac5b5dc0bf7ed3b753738fcd8f))
* add operator-approved current ontology declarations ([ebfe472](https://github.com/therandomsecurityguy/signet/commit/ebfe4724babb625d9cd5282ad11a2f2056d2a492))
* add published validation report ontology impact ([5ead144](https://github.com/therandomsecurityguy/signet/commit/5ead14425e33486612a4b42aedcd7c562eb29f80))
* add published validation report ontology impact ([d35ab2d](https://github.com/therandomsecurityguy/signet/commit/d35ab2d7a1ad0159c201bd61e87e61ad52ac2116))
* add read-only TUF SDK and CLI inspection surfaces ([10ccb07](https://github.com/therandomsecurityguy/signet/commit/10ccb07c1ce5af63cef0f756a6e8b56fb3153a37))
* add read-only TUF SDK and CLI inspection surfaces ([c2c29b3](https://github.com/therandomsecurityguy/signet/commit/c2c29b3a6a180e23b0a1b9985b92b388038ff200))
* add TUF snapshot and timestamp metadata roles ([1ed55d4](https://github.com/therandomsecurityguy/signet/commit/1ed55d40e7b429442cc9ceecc851b768c2aaaab4))
* add TUF snapshot and timestamp metadata roles ([95a6ec2](https://github.com/therandomsecurityguy/signet/commit/95a6ec22eb46056c77dd4dd3902950b56e537c35))
* add TypeScript SDK local TUF verification helpers ([9282a56](https://github.com/therandomsecurityguy/signet/commit/9282a56cef9a41864c01b36f1561a13f5f521bb2))
* add TypeScript SDK local TUF verification helpers ([4a6bd69](https://github.com/therandomsecurityguy/signet/commit/4a6bd6954ad6b07867506c1cae886bc7bf8bbbfc))
* advisory ontology drift analysis ([cce42b7](https://github.com/therandomsecurityguy/signet/commit/cce42b710070c7ab79269a8e6eb76352a8b2533d))
* **api:** signed webhook delivery over canonical governance events ([6cc922d](https://github.com/therandomsecurityguy/signet/commit/6cc922dbff84cdb42d0a9c4aa6d58de9e34fd8cf))
* **api:** signed webhook delivery over canonical governance events ([b2e5b31](https://github.com/therandomsecurityguy/signet/commit/b2e5b31536fefe3ab2c140d0c009f757934a7a4d))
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
* expose normalized policy gate metadata ([c8427e7](https://github.com/therandomsecurityguy/signet/commit/c8427e77e2232a7df3cb04223fc0f6c7510173c4))
* expose normalized policy gate metadata ([c64bdd2](https://github.com/therandomsecurityguy/signet/commit/c64bdd29b1dcfc585648e69113414afe3e52a7d6))
* expose pending human-review queue across read surfaces ([412e3ce](https://github.com/therandomsecurityguy/signet/commit/412e3ce99c9ecd10a61996776d8b6ec40d030eba))
* expose pending human-review queue across read surfaces ([f1c2128](https://github.com/therandomsecurityguy/signet/commit/f1c21285bedb2d127bafd9773cfa0b84c618e851))
* expose policy and ontology packages across read surfaces ([7e0060e](https://github.com/therandomsecurityguy/signet/commit/7e0060e59c5f16aa435cd4ad845d1f13aeefb068))
* expose policy and ontology packages across read surfaces ([f2a94bf](https://github.com/therandomsecurityguy/signet/commit/f2a94bf52b0bdccfdcd66ef5862c1a49a0f795b9))
* expose recertification and revalidation reads across surfaces ([b482aa0](https://github.com/therandomsecurityguy/signet/commit/b482aa09b58e1a109a644df0130e920af0ce7bef))
* expose recertification and revalidation reads across surfaces ([bf93eb8](https://github.com/therandomsecurityguy/signet/commit/bf93eb81685272c75a1fa4494530cd6ca814d9b3))
* expose time-aware navigation and planning reads ([18d1714](https://github.com/therandomsecurityguy/signet/commit/18d1714d06ff660adcd7b8d97899201029776207))
* expose time-aware navigation and planning reads ([b4054b7](https://github.com/therandomsecurityguy/signet/commit/b4054b747d70789b865967583d683cdd2b90a7ee))
* expose trust-root posture across read surfaces ([8e19860](https://github.com/therandomsecurityguy/signet/commit/8e198600d0e6d98ac3c0b2cafb5abccc8860d07c))
* expose trust-root posture across read surfaces ([488ae79](https://github.com/therandomsecurityguy/signet/commit/488ae7994d52536ed98ff57795d41a434e75e781))
* expose trusted public keys across read surfaces ([966bbab](https://github.com/therandomsecurityguy/signet/commit/966bbab2b834566070329190cf23eb073ed21987))
* expose trusted public keys across read surfaces ([c44fe46](https://github.com/therandomsecurityguy/signet/commit/c44fe46c94659a14fa2b7d0316d5bf807024a4dc))
* expose usage signals and reliability feedback reads ([740f633](https://github.com/therandomsecurityguy/signet/commit/740f6337493ad1a4951ae803e04964946b76589e))
* expose usage signals and reliability feedback reads ([8a5b042](https://github.com/therandomsecurityguy/signet/commit/8a5b042227002ac6b9d6015b0bd0920d5d27e9a7))
* expose witness coverage across read surfaces ([cea80b1](https://github.com/therandomsecurityguy/signet/commit/cea80b1ea20726b799fda650748f22dc3a5a118a))
* expose witness coverage across read surfaces ([8529869](https://github.com/therandomsecurityguy/signet/commit/8529869337882bc7bcbd70ac4637c8901cb76c13))
* immutable ontology supersession lineage ([cb3ea93](https://github.com/therandomsecurityguy/signet/commit/cb3ea9304bf3ccf12197bd6fbbceaa7cb3c231e6))
* operator-approved current ontology declarations ([d4d5c12](https://github.com/therandomsecurityguy/signet/commit/d4d5c12cf7d6bacad0ff089457819242a27bc6d1))
* **registry:** add exact ontology certification gate ([4f4c889](https://github.com/therandomsecurityguy/signet/commit/4f4c88905f154fe5c0b22fac77f00215bac20c53))
* **registry:** add exact ontology certification gate ([e98c866](https://github.com/therandomsecurityguy/signet/commit/e98c866931aa52f8e957033d731dd10840e1d617))
* **registry:** add opt-in TUF-style trust metadata ([995c74d](https://github.com/therandomsecurityguy/signet/commit/995c74d1ddf4fd781be76b8b0705e7b66fb89f6a))
* **registry:** add opt-in TUF-style trust metadata ([f7c245e](https://github.com/therandomsecurityguy/signet/commit/f7c245e7a1b66c65b577ee1f2a4e2a4835727704))
* **registry:** advisory consumer usage feedback loop ([35a5aa3](https://github.com/therandomsecurityguy/signet/commit/35a5aa3e27bf3b75d548b0c41ae98b30b3ab069f))
* **registry:** advisory consumer usage feedback loop ([cf0dc12](https://github.com/therandomsecurityguy/signet/commit/cf0dc12e60d47283dc351b5801ffce1c826c79a8))
* **registry:** bounded ontology-aware semantic discovery ([32aab43](https://github.com/therandomsecurityguy/signet/commit/32aab4341760b6b17d184b3ad8cac943ce07da66))
* **registry:** bounded ontology-aware semantic discovery ([2236f02](https://github.com/therandomsecurityguy/signet/commit/2236f020ea16553738664783213c991df7a955ec))
* **registry:** writer-isolated catalog namespaces ([ea9ee3c](https://github.com/therandomsecurityguy/signet/commit/ea9ee3c20d1647cb3ff8a7a6afd3efb3103081f0))
* **registry:** writer-isolated catalog namespaces ([de46b51](https://github.com/therandomsecurityguy/signet/commit/de46b514fb9e7de36503b50f9c9c9446612102dd))
* support registry_shape ontology recertification impact ([11fb4eb](https://github.com/therandomsecurityguy/signet/commit/11fb4eb86508d76ef38df2820317d31f37a3b7cc))
* support registry_shape ontology recertification impact ([3831c65](https://github.com/therandomsecurityguy/signet/commit/3831c6582845b2fd93db3f5830b1bf2d6723a656))
* surface ontology governance in attention inbox ([07bdd59](https://github.com/therandomsecurityguy/signet/commit/07bdd591e9041f54dbb281af3828563a6420a313))
* surface ontology governance in attention inbox ([92e26b7](https://github.com/therandomsecurityguy/signet/commit/92e26b7358dfd2579abe61bede9ae3c65f228cec))
* verify TUF snapshot and timestamp chains offline ([1e8fa20](https://github.com/therandomsecurityguy/signet/commit/1e8fa203d4499bb689cfa32da0a6165e4a7e30d0))
* verify TUF snapshot and timestamp chains offline ([1dceda5](https://github.com/therandomsecurityguy/signet/commit/1dceda522527e636787f5af6222f0ebb47600cea))

## [0.1.28](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.27...registry-sdk-v0.1.28) (2026-12-15)


### Features

* **api:** operator attention inbox (GET /v1/attention) + webapp surface ([b6cdda4](https://github.com/therandomsecurityguy/signet/commit/b6cdda49ebd5efb8226bcf60ebb0785c15d6aaff))
* **api:** operator attention inbox (GET /v1/attention) + webapp surface ([c4079c2](https://github.com/therandomsecurityguy/signet/commit/c4079c2bceb618b382260fc2b58a5e0eb95267cf))
* **registry:** certification scope/environment metadata ([a0d1a32](https://github.com/therandomsecurityguy/signet/commit/a0d1a32bf20b735c132fa224efe638a201a7c658))
* **registry:** certification scope/environment metadata ([632367f](https://github.com/therandomsecurityguy/signet/commit/632367f79925cafcab53adaeabb5bd657f72070a))
* **registry:** keyless provenance signatures via prepare-then-attach ([2836f5e](https://github.com/therandomsecurityguy/signet/commit/2836f5e637a2157edef1536f78124aefe5fcd6d6))
* **registry:** keyless provenance signatures via prepare-then-attach ([f734181](https://github.com/therandomsecurityguy/signet/commit/f73418169a7b09d01112c3b5441c6c7a8363ce8d))
* **registry:** trust-root key-rotation policy + posture report ([e1c8ee5](https://github.com/therandomsecurityguy/signet/commit/e1c8ee598d1d1e49098a6ec0c7915cf8c2d7a247))
* **registry:** trust-root key-rotation policy + posture report ([549b937](https://github.com/therandomsecurityguy/signet/commit/549b93765e0d795fbf21bb96c5a891153fe09bfa))

## [0.1.26](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.25...registry-sdk-v0.1.26) (2026-12-09)


### Features

* **security:** ML-DSA-65 (FIPS 204) PQC signatures across all four verifiers ([343d696](https://github.com/therandomsecurityguy/signet/commit/343d696131c46e66247861ad23ba93288f511464))
* **security:** operator ML-DSA-65 signing + PQC posture docs ([20d156f](https://github.com/therandomsecurityguy/signet/commit/20d156f5f8a8c3bf693e157deafce99e8a6cb14d))
* **security:** PQC-native publication signatures (ML-DSA-65) + require_pqc_signature gate ([d3ae137](https://github.com/therandomsecurityguy/signet/commit/d3ae13756f176dfa23ad2c58f6e9cc245cf2368a))
* **security:** require_pqc_signature certification gate (ML-DSA-65) ([703516f](https://github.com/therandomsecurityguy/signet/commit/703516f44a0a7efa231e39e6b965fe3e68318abf))
* **security:** shared verification conformance corpus across all four verifiers ([ebd003f](https://github.com/therandomsecurityguy/signet/commit/ebd003f60ed0723c01fa457902dc885a1b586708))
* **security:** shared verification conformance corpus across all four verifiers ([f93ed08](https://github.com/therandomsecurityguy/signet/commit/f93ed0855924bbfcf72e0bad842f858a4a33f7f5))

## [0.1.25](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.24...registry-sdk-v0.1.25) (2026-11-30)


### Features

* **registry:** connector requirements + connector-filtered discovery (WS43 slice 5) ([1fba95e](https://github.com/therandomsecurityguy/signet/commit/1fba95e41f0f8ae71eb0fe013ed74a91071affaa))
* **registry:** connector requirements + connector-filtered discovery (WS43 slice 5) ([b650ea3](https://github.com/therandomsecurityguy/signet/commit/b650ea31a0916ba25ce3e8c6b222cbf9ab9f8534))

## [0.1.24](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.23...registry-sdk-v0.1.24) (2026-11-29)


### Features

* **activity:** process/task lineage view (WS41 close-out) ([e089545](https://github.com/therandomsecurityguy/signet/commit/e0895453eca04d5a15a1dcfc6d3b3c3b6f019c03))
* **activity:** process/task lineage view (WS41 close-out) ([d69f3c8](https://github.com/therandomsecurityguy/signet/commit/d69f3c8a87c0d0b5e87012a6e8dc6b697aba8c70))

## [0.1.23](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.22...registry-sdk-v0.1.23) (2026-11-28)


### Features

* **policy:** publish-time gate hints + webapp playground ([1e98cc1](https://github.com/therandomsecurityguy/signet/commit/1e98cc12cb98dd31330e31af7dcc27c50c55a56a))

## [0.1.22](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.21...registry-sdk-v0.1.22) (2026-11-27)


### Features

* **policy:** dry-run simulation endpoint (zero side effects) ([81c66b6](https://github.com/therandomsecurityguy/signet/commit/81c66b6af9f18e3ff9ec0902221c0112ba44a4b1))
* **policy:** dry-run simulation endpoint (zero side effects) ([916e1aa](https://github.com/therandomsecurityguy/signet/commit/916e1aa78fe25cbd1d14c8f2232f5817f672b84d))

## [0.1.21](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.20...registry-sdk-v0.1.21) (2026-11-27)


### Features

* **usage:** surface reliability signals (queue, MCP, webapp) ([bd45719](https://github.com/therandomsecurityguy/signet/commit/bd4571992f5fe72a963288b51dd9903434033d83))

## [0.1.20](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.19...registry-sdk-v0.1.20) (2026-11-26)


### Features

* **usage:** aggregate reliability signals feeding trust ranking ([f0019bd](https://github.com/therandomsecurityguy/signet/commit/f0019bd481240955d8f6730eda74bbdc2d86ac21))
* **usage:** aggregate reliability signals feeding trust ranking ([deb2995](https://github.com/therandomsecurityguy/signet/commit/deb299551c9bad2403bdffd72614c886b63c3b82))

## [0.1.19](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.18...registry-sdk-v0.1.19) (2026-11-26)


### Features

* **events:** trust event feed (filtered read + SSE stream) ([9299b09](https://github.com/therandomsecurityguy/signet/commit/9299b09c13e3637dc371ec71e07568852e875d2e))
* **events:** trust event feed (filtered read + SSE stream) ([99180f4](https://github.com/therandomsecurityguy/signet/commit/99180f4878fec831a88997afb3d51b45bc03c5d5))
* **recertify:** in-UI recertification and certification renewal ([a543a86](https://github.com/therandomsecurityguy/signet/commit/a543a86a09394fba50298de4d0fe83d5c24ced06))

## [0.1.18](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.17...registry-sdk-v0.1.18) (2026-11-26)


### Features

* **revalidation:** recertification queue and scheduled re-validation ([376d868](https://github.com/therandomsecurityguy/signet/commit/376d86881cea8c12da3fc09396721a6eebcb9043))
* **revalidation:** recertification queue and scheduled re-validation ([45f475d](https://github.com/therandomsecurityguy/signet/commit/45f475df0314c32a8811208e2778f2e1bd9fcd6b))

## [0.1.17](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.16...registry-sdk-v0.1.17) (2026-11-25)


### Features

* **freshness:** staleness signals on read surfaces ([705a396](https://github.com/therandomsecurityguy/signet/commit/705a396c4c0343a852b5676ea2994822233e056a))
* **freshness:** staleness signals on read surfaces ([78141ae](https://github.com/therandomsecurityguy/signet/commit/78141aee5c4e03f4d1bbb89159841aa97a9bbf72))

## [0.1.16](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.15...registry-sdk-v0.1.16) (2026-11-25)


### Features

* **tags:** operator-curated tags with filters, search, and chips ([dfe504d](https://github.com/therandomsecurityguy/signet/commit/dfe504d0715776fb71a8ae78799809999fe61724))
* **tags:** operator-curated tags with filters, search, and chips ([9568b66](https://github.com/therandomsecurityguy/signet/commit/9568b66041dfebf3c9d0f18cfcec1eb4d35d09e4))

## [0.1.15](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.14...registry-sdk-v0.1.15) (2026-11-25)


### Features

* **search:** deterministic semantic search over claims, text, and trust ([27e7bec](https://github.com/therandomsecurityguy/signet/commit/27e7bec606e40f4c4596e1954683a58970e9f415))

## [0.1.14](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.13...registry-sdk-v0.1.14) (2026-11-25)


### Features

* **trust:** deterministic trust ranking for list and search surfaces ([e7d4c1e](https://github.com/therandomsecurityguy/signet/commit/e7d4c1ee313a79ee7fc984c9caaa9571592c9c7d))
* **trust:** deterministic trust ranking for list and search surfaces ([5fea168](https://github.com/therandomsecurityguy/signet/commit/5fea168c6db461758db25d85bb8d8d2e9de0dc33))

## [0.1.13](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.12...registry-sdk-v0.1.13) (2026-11-23)


### Features

* **registry:** cross-log anchoring comparison (governance log vs companion) ([5ca3bd7](https://github.com/therandomsecurityguy/signet/commit/5ca3bd7cf8c76a28dd79f24be13b2dc93abca542))
* **registry:** cross-log anchoring comparison (governance log vs companion) ([393c166](https://github.com/therandomsecurityguy/signet/commit/393c166af84a660ac9afb0955ef4c600abac1662))

## [0.1.12](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.11...registry-sdk-v0.1.12) (2026-11-23)


### Features

* **registry:** advisory, deterministic witness trust scoring (opt-in) ([d7e2065](https://github.com/therandomsecurityguy/signet/commit/d7e2065339816f5eda85cbe7f865528b3f1229b5))

## [0.1.11](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.10...registry-sdk-v0.1.11) (2026-11-22)


### Features

* **registry:** cross-log witness coverage reporting ([ca100a8](https://github.com/therandomsecurityguy/signet/commit/ca100a8c0fc7a3a2274529daf1190d3243a145cc))
* **registry:** cross-log witness coverage reporting ([4c8feb5](https://github.com/therandomsecurityguy/signet/commit/4c8feb58afa132f2701a97964824cd106002607e))

## [0.1.10](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.9...registry-sdk-v0.1.10) (2026-11-21)


### Features

* **registry:** fail-closed gossip provenance (attachment, source evidence, verified relay chains) ([362fd6e](https://github.com/therandomsecurityguy/signet/commit/362fd6ea3c29c9fbae3e5d7e30f2936275d3a6ae))

## [0.1.9](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.8...registry-sdk-v0.1.9) (2026-11-21)


### Features

* **registry:** read-only de-facto vocabulary corpus analysis ([9063ddf](https://github.com/therandomsecurityguy/signet/commit/9063ddf7ca47b00f846fa6b0b76ac88216845785))
* **registry:** read-only de-facto vocabulary corpus analysis ([1fc680f](https://github.com/therandomsecurityguy/signet/commit/1fc680f9b270f9235a4b211e7b09b9a7d896d5e7))

## [0.1.8](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.7...registry-sdk-v0.1.8) (2026-11-20)


### Features

* **registry:** one-way cross-format de-facto promotion (legacy JSON -&gt; authored OWL) ([9e570ff](https://github.com/therandomsecurityguy/signet/commit/9e570ff9cb2e773900c81bdfea35b524d9f68e7a))
* **registry:** one-way cross-format de-facto promotion (legacy JSON → authored OWL) ([fae075e](https://github.com/therandomsecurityguy/signet/commit/fae075ed99d199b61458dfc5216a1b70770ae4e3))

## [0.1.7](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.6...registry-sdk-v0.1.7) (2026-11-20)


### Features

* **registry:** waxing-style witness cosignatures + distinct-witness quorum ([fdca474](https://github.com/therandomsecurityguy/signet/commit/fdca474e847e8e9010eec0d2beac00890b66e0a8))
* **registry:** waxing-style witness cosignatures + distinct-witness quorum ([6e3ffe7](https://github.com/therandomsecurityguy/signet/commit/6e3ffe7048006b0ce3ef20f08344bacf2861eecf))

## [0.1.6](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.5...registry-sdk-v0.1.6) (2026-11-17)


### Features

* **registry:** authored OWL Turtle ontology packages ([8edc2e9](https://github.com/therandomsecurityguy/signet/commit/8edc2e9c915261642864e37fe8bb665d3cd08ea9))
* **registry:** authored OWL Turtle ontology packages (RDF/OWL) ([7e486d5](https://github.com/therandomsecurityguy/signet/commit/7e486d5e8d1b7bb2c90a565ff702800c825144b6))

## [0.1.5](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.4...registry-sdk-v0.1.5) (2026-11-17)


### Features

* **registry:** signed validation reports + evidence transparency docs (PR B) ([983ebc9](https://github.com/therandomsecurityguy/signet/commit/983ebc9ef27f6246198c9828db70d36aa3198ed4))
* **registry:** signed validation reports + evidence transparency docs (PR B) ([e2e746e](https://github.com/therandomsecurityguy/signet/commit/e2e746ee017bdd7f19a7268050743611af10bf71))

## [0.1.4](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.3...registry-sdk-v0.1.4) (2026-11-16)


### Features

* **registry:** detached provenance signatures with valid/invalid/stale verdicts (PR 2/3) ([1bd5759](https://github.com/therandomsecurityguy/signet/commit/1bd5759557b181878cf26fa3eac5d2c06a8b1681))

## [0.1.3](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.2...registry-sdk-v0.1.3) (2026-11-16)


### Features

* **registry:** canonical provenance export with JSON-LD and RDFC-1.0 digest ([57cc115](https://github.com/therandomsecurityguy/signet/commit/57cc115fe1497a96e5f5bb194f0be29354530d9f))
* **registry:** canonical provenance export with JSON-LD and RDFC-1.0 digest (PR 1/3) ([d46771a](https://github.com/therandomsecurityguy/signet/commit/d46771abc1f65e75c9a68fab8545dbde155c9b04))

## [0.1.2](https://github.com/therandomsecurityguy/signet/compare/registry-sdk-v0.1.1...registry-sdk-v0.1.2) (2026-11-16)


### Features

* **api:** authored W3C SHACL Turtle policy packages ([287bea6](https://github.com/therandomsecurityguy/signet/commit/287bea63b9b105c8aaeef411ddfcf107936edc92))
* **api:** authored W3C SHACL Turtle policy packages (PR 2/3) ([35cdc4d](https://github.com/therandomsecurityguy/signet/commit/35cdc4d6bd826f7426054b1992eee1741ba1ffe6))
