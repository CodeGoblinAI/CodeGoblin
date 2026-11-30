/**
 * Everyday English words, so that dictation never "corrects" one into a name that happens to sound like it
 * ("please remain here" must not become "please Riemann here"). Every word found, in lower case, in the prose of at
 * least six files of a large body of code comments and documentation, with a list of
 * everyday spoken ones after it (code never mentions lunch). Not a spelling dictionary.
 */
export const ORDINARY = new Set((
  "aaa abbreviated abbreviation abbreviations abc abcd abcde abi ability able abort aborted aborting aborts about above abrupt abs absence absent absl " +
  "absolute absolutely absorb abspath abstract abstraction abstracts absurd abuse accelerate accelerated acceleration accelerator accept acceptable " +
  "acceptance accepted accepting accepts access accessed accesses accessible accessing accessor accessors accidental accidentally accommodate " +
  "accompanying accomplish accomplished according accordingly account accounted accounting accounts accumulate accumulated accumulates accumulating " +
  "accumulation accumulator accuracy accurate accurately achieve achieved acquire acquired acquires acquiring acquisition across act acting action " +
  "actions activate activated activates activating activation activations active activity acts actual actually acute acyclic adapt adaptation adapted " +
  "adapter adapters adaptive adaptor add added adding addition additional additionally additions additive addr address addressed addresses addressing " +
  "adds adefossez adequate adhere adj adjacency adjacent adjust adjusted adjusting adjustment adjustments adjusts admits admonition adodbapi adopt " +
  "adopted adoption advance advanced advances advantage advantages advertise advertised advertising advised affect affected affecting affects affine " +
  "affinity aforementioned afresh after afterwards again against age agent ages aggregate aggregated aggregates aggregating aggregation aggressive " +
  "agnostic ago agree agreed agreement agrees ahead aid aifc aim aims ain aiohttp aka akin ala albeit album alert alg algebra algebraic algo algorithm " +
  "algorithmic algorithms alias aliased aliases aliasing align aligned aligning alignment alignments aligns alike alive all allclose alloc alloca " +
  "allocate allocated allocates allocating allocation allocations allocator allow allowable allowed allowing allows almost alone along alongside alpha " +
  "alphabet alphabetic alphabetical alphabetically alphanumeric alphas already also alt alter altered altering alternate alternating alternative " +
  "alternatively alternatives although altogether aluminum always amax ambiguities ambiguity ambiguous ambiguously amenable amin among amongst amount " +
  "amounts amplitude analogous analogy analyse analysed analysis analytic analyze analyzed analyzing ancestor ancestors anchor anchored anchors and angle " +
  "angles angular anim animate animated animates animation animations annotate annotated annotates annotating annotation annotations annoying anonymous " +
  "another ansi answer answered answering answers anthrotype anti any anymore anyone anything anytime anytree anyway anyways anywhere apart api app " +
  "apparent apparently appauthor appdata appear appearance appeared appearing appears append appended appending appends appid apple applicability " +
  "applicable application applications applied applies apply applying appname approach approaches appropriate appropriately approx approximate " +
  "approximated approximately approximates approximating approximation approximations apps arange arbitrarily arbitrary arborescence arborescences arc " +
  "arch architecture architectures archive archives arcs are area areas aren arg arglist argmax argparse args argsort argtypes arguably argument " +
  "arguments argv arise arises arising arithmetic around arr arrange arranged arranges array arrays arrive arrived arrives arrow arrows art article " +
  "artifact artifacts artificial artist ary asanyarray asarray ascender ascending ascent ascii asfortranarray aside ask asked asking asks asm aspect " +
  "aspects assemble assembled assemblies assembly assert asserted asserting assertion assertions asserts assign assignable assigned assigning assignment " +
  "assignments assigns assist assistance associate associated associates association assume assumed assumes assuming assumption assumptions ast astype " +
  "asymmetric asymptotic asymptotically async asynchronous asynchronously asyncio atexit atlas atol atom atomic atomically atoms attach attached attaches " +
  "attaching attachment attack attacker attacks attempt attempted attempting attempts attention attentions attr attrib attribs attribute attributed " +
  "attributes attrname attrs aud audience audio audit auditing augment augmentation augmented augmenting auth authenticate authenticated authenticating " +
  "authentication author authority authorization authorized authors auto autocall autocompletion autodetect automanimcolormodule automate automated " +
  "automatic automatically automation automethod autosummary auxiliary avail availability available avar average averaged averaging avg avoid avoided " +
  "avoiding avoids await awaitable awaited awaiting aware away awesome awkward aws axes axial axis azimuthal back backed backend backends background " +
  "backgrounds backing backoff backport backported backslash backslashes backslashreplace backspace backtrack backtracking backup backward backwards bad " +
  "badly bag bail baked balance balanced balances balancing ball band banded bands bandwidth banner bar barbell bare barrier bars base baseclass based " +
  "baseline basename basenames bases bash basic basically basis batch batched batches batching battery baz bbb bbox beam beams bearer bearing beartype " +
  "beartypeable beat beats became because become becomes becoming been before beforehand began begin beginning begins behalf behave behaved behaves " +
  "behaving behavior behaviors behaviour behind being believe belong belonging belongs below benchmark benchmarking beneath beneficial benefit benefits " +
  "bert beside besides best beta better between betweenness beware beyond bezier bgcolor bias biconnected bidirectional big bigger biggest bin binaries " +
  "binary bind binding bindings binds binomial binop bins bint bipartite bisection bit bitcode bitmap bitmaps bitmask bitrate bits bitwidth bitwise " +
  "bizarre black blah blank blanks blend blindly blink blk blob blobs block blocked blocking blockquote blocks blocksize blow blue bodies body bogus " +
  "boilerplate bold book bookkeeping bool boolean booleans bools boot bootstrap bootstrapping border borders bore boring borrowed both bother botocore " +
  "bottleneck bottom bound boundaries boundary bounded bounding bounds box boxed boxes boxing bpp brace braces bracket bracketed brackets brahms branch " +
  "branches branching break breaking breakpoint breakpoints breaks brevity bridge bridges brief briefly bright bring brings broad broadcast broadcastable " +
  "broadcasted broadcasting broadcasts broadly broke broken brought browse browser browsers brute bubble bucket buckets buf buff buffer buffered " +
  "buffering buffers bufsize bug buggy bugs build builder builders building builds built builtin builtins bulge bulges bulk bullet bump bumping bunch " +
  "bundle bundled business busy but button buttons bypass bypassed bypasses bypassing byte bytearray bytecode byteorder bytes bytestream bytestring " +
  "bytestrings cache cached caches caching cadquery cairo calc calculate calculated calculates calculating calculation calculations calendar calibration " +
  "call callable callables callback callbacks called callee caller callers calling calls calltypes came camera can cancel canceled cancellation " +
  "cancellations cancelled cancelling cancels candidate candidates cannot canonical canonicalize canonicalized canvas cap capabilities capability capable " +
  "capacities capacity capital capitalized capped caps caption capture captured captures capturing card cardinality care careful carefully cares caret " +
  "carriage carried carries carry carrying cartesian case cased cases casing cast casted casting casts cat catalog catastrophic catch catches catching " +
  "categorical categories category caught causal cause caused causes causing caution caveats ccw cdef cdot cdots ceil ceiling cell cells cent center " +
  "centered centering centers centimeter central centrality centripetal centroid cert certain certainly certifi certificate certificates certs cffi cfg " +
  "cfunc chain chained chaining chains challenge chamfer chance chances change changed changes changing channel channels chapter char character " +
  "characteristic characteristics characters charge chars charset charsets charstring charstrings chart cheap cheaper cheat check checked checker " +
  "checkers checking checkout checkpoint checks checksum checksums chi child children choice choices choose chooses choosing chop chord chose chosen " +
  "chroma chromagram chrome chunk chunked chunking chunks chunksize cimport cimported cipher ciphers ciphertext circ circle circles circuit circular " +
  "circumstances circumvent city claim claims clamp clamped clamping clang clarity clash clashes class classes classic classical classification " +
  "classified classifies classify classmethod classmethods classname classnames clause clauses clean cleaned cleaner cleaning cleanly cleans cleanup " +
  "clear cleared clearer clearing clearly clears clever cli click clicked clicking clicks client clients clip clipboard clipped clipping clique cliques " +
  "clobber clobbering clock clockwise clone cloned clones cloning close closed closely closeness closer closes closest closing closure closures cloud " +
  "cloudpickle cls club clue cluster clustering clusters clutter cmap cmath cmd cmdline cmp cname coarse coclass code codebase codec codecs coded codegen " +
  "codepoint codepoints codes coding coef coefficient coefficients coerce coerced coerces coercible coercing coercion coincide coincident col cold " +
  "colinear collapse collapsed collapses collapsing collect collected collecting collection collections collector collects collide collinear collision " +
  "collisions colon colons color colored coloring colormap colors colorspace colour colours cols column columns com combination combinations " +
  "combinatorial combine combined combines combining combo come comes coming comm comma command commandline commands commas comment commented comments " +
  "commit commits committed committing common commonly comms communicate communicating communication communities community commutative comp compact " +
  "compactness companion comparable comparator compare compared compares comparing comparison comparisons compat compatibility compatible compensate " +
  "compilation compile compiled compiler compilers compiles compiling complain complaining complains complaints complement complementary complete " +
  "completed completely completeness completer completers completes completing completion completions complex complexity compliance compliant complicated " +
  "complies comply component components compose composed composite composition compound compounds comprehension comprehensions comprehensive compress " +
  "compressed compression compressor comprises comprising compromise computation computational computationally computations compute computed computer " +
  "computes computing comtypes concat concatenate concatenated concatenates concatenating concatenation concave concentric concept concepts conceptually " +
  "concern concerned concerning concerns concert concise concrete concurrency concurrent concurrently cond conda condensed condition conditional " +
  "conditionally conditioned conditions cone conf confidence confident confidentiality config configs configurable configuration configurations configure " +
  "configured configures configuring confirm confirmation confirmed confirms conflict conflicting conflicts conform conforming conforms confuse confused " +
  "confusing confusion conical conjugate conjunction conn connect connected connecting connection connections connectivity connector connects consecutive " +
  "consecutively consequence consequently conservative conserve consider considerable considerably consideration considerations considered considering " +
  "considers consist consistency consistent consistently consisting consists console consolidated const constant constantly constants constitute " +
  "constitutes constrain constrained constrains constraint constraints construct constructed constructing construction constructor constructors " +
  "constructs consts consult consulted consume consumed consumer consumers consumes consuming consumption contact contacts contain contained container " +
  "containers containing containment contains contender content contention contents context contextmanager contexts contextual contextually contig " +
  "contiguity contiguous continuation continuations continue continued continues continuing continuity continuous continuously contour contours contract " +
  "contracted contracting contraction contrary contrast contrastive contrib contribute contributed contributes contribution contributions contributor " +
  "contributors control controlled controller controlling controls conv convenience convenient conveniently convention conventional conventions converge " +
  "convergence convergent converges conversation conversion conversions convert converted converter converters convertible converting converts convex " +
  "convey convoluted convolution convolutional convolutions convolve cookie cookies cool cooperative coord coordinate coordinates coords cope copied " +
  "copies coplanar coprime copy copying copyright copyto core cores corner corners coro coroutine coroutines correct corrected correction correctly " +
  "correctness correlation correspond correspondence corresponding corresponds corrupt corrupted corruption cos cosh cosine cost costly costs could " +
  "couldn count counted counter counterclockwise counterpart counterparts counters counting counts couple coupled coupling course courtesy covariance " +
  "covariant cover coverage covered covering covers cpdef cpp cpu cpython crafted crash crashed crashes crashing crazy crc create created creates " +
  "creating creation creator credential credentials credits criteria criterion critical crop cropped cropping cross crosses crossing crossings crucial " +
  "crude cryptographic cryptography css csv ctor ctrl ctx ctype ctypes cube cubic cubin cuda cudf cumbersome cumsum cumulative cup curl curly currency " +
  "current currently cursor curvature curve curved curves custom customer customizable customization customizations customize customized customizing cut " +
  "cutoff cutoffs cuts cutset cutting cvar cvt cwd cyan cycle cycles cyclic cycling cylinder cylindrical cython daemon daemonic dance dangerous dangling " +
  "dark darwin dash dashed dashes dask data database databases dataclass dataclasses datadict dataframe dataframes datagram dataset datasets datatype " +
  "datatypes date dates datetime datetimes dateutil dave day days dbg ddof deactivate deactivated dead deadline deadlock deadlocks deal dealing " +
  "deallocation deals dealt debug debugger debugging dec decay decaying decide decided decides deciding decimal decimals decision decisions decl " +
  "declaration declarations declarative declare declared declares declaring decode decoded decoder decoders decodes decoding decompile decompiled " +
  "decompiling decompose decomposed decomposition decompress decompressed decompression decompressor decorate decorated decorates decorating decoration " +
  "decorations decorator decorators decrease decreased decreases decreasing decref decrement decremented decrementing decrypt decrypted decrypting " +
  "decryption dedent dedicated dedication deduce deduced deduction deduplicate deduplicated deemed deep deepcopy deeper deeply def default defaultdict " +
  "defaulted defaulting defaults defeat defeats defect defects defensive defensively defer deferred deferring defers define defined defines defining " +
  "definite definitely definition definitions deflate deflection defpoints defs deg degenerate degeneration degree degrees del delay delayed delays " +
  "delegate delegated delegates delegating delegation delete deleted deletes deleting deletion deliberate deliberately delimited delimiter delimiters " +
  "deliver delivered dels delta deltas delvewheel demand demands demo demonstrate demonstrated demonstrates demonstration denied denoising denom " +
  "denominator denote denoted denotes denoting dense denser density depend dependence dependencies dependency dependent depending depends deployed " +
  "deprecate deprecated deprecates deprecating deprecation deprecations depth deque der dereference dereferenced derivation derivative derivatives derive " +
  "derived derives deriving desc descend descendant descendants descender descending descent descr describe described describes describing description " +
  "descriptions descriptive descriptor descriptors deserialization deserialize deserialized deserializes deserializing design designate designated " +
  "designed designer designspace desirable desired desktop despite dest destination destroy destroyed destroys destruction destructor desynchronized " +
  "detach detached detail detailed details detect detected detecting detection detector detects determinant determination determine determined determines " +
  "determining deterministic dev develop developed developer developers developing development deviate deviates deviation deviations device devices diag " +
  "diagnostic diagnostics diagonal diagonals diagram dialog diameter diameters diamond dict dictates dictionaries dictionary dicts did didn die dies diff " +
  "differ difference differences different differentiable differential differentiate differentiated differentiating differentiation differently differing " +
  "differs difficult diffs diffusers diffusion digest digests digit digital digits digraph digraphs dim dimension dimensional dimensionality " +
  "dimensionless dimensions dimline dims dimstyle dir direct directed direction directional directions directive directives directly directories " +
  "directory dirname dirs dirty dis disable disabled disables disabling disagree disallow disallowed disallows disambiguate disappear disappeared " +
  "disappears disassembly discard discarded discarding discards disclaimer disconnect disconnected disconnects discontinuities discontinuity " +
  "discontinuous discourage discouraged discover discovered discovering discovery discrepancy discrete discussed discussion discussions disjoint disk " +
  "disks dispatch dispatched dispatcher dispatches dispatching dispid dispinterface displacement display displayed displaying displays disposal dispose " +
  "disposed dist distance distances distant distinct distinction distinguish distinguishable distinguished distinguishes distinguishing distribute " +
  "distributed distributing distribution distributions distro distros distutils ditto div diverges diversity divide divided divider divides dividing " +
  "divisible division divisor divmod django dlitz dll doc docker docs docstring docstrings doctest doctests doctype document documentation documented " +
  "documenting documents does doesn dog doi doing dollar domain domains dominance dominated dominating don done dot dots dotted double doubles doubling " +
  "doubly doubt down downcast downgrade download downloaded downloading downloads downstream downwards dpi dps draft drag drags drain drained drains " +
  "dramatically draw drawable drawing drawings drawn draws drift drive driven driver drives drop dropout dropped dropping drops dry dst dtor dtype dtypes " +
  "dual dubious duck duckdb due dumb dummy dump dumped dumping dumps dunder duplex duplicate duplicated duplicates duplicating duplication duration " +
  "during dxf dxfattribs dynamic dynamically dynamics each eager eagerly earlier earliest early ease easier easiest easily easy eat echo edge edgelist " +
  "edges edit editable edited editing edition editor editors edits effect effective effectively effects efficiency efficient efficiently effort egg eggs " +
  "eig eigenvalue eigenvalues eigenvector eigenvectors eight einops einsum either elapsed elem element elementary elements elementwise elevation elif " +
  "eligible eliminate eliminated eliminates eliminating elimination ellipse ellipses ellipsis elliptic elliptical else elsewhere emacs email embed " +
  "embedded embedding embeddings embeds emission emit emits emitted emitter emitting emoji emphasis empirical empirically employ employed empty emulate " +
  "emulated emulates emulating emulation enable enabled enables enabling enc encapsulate encapsulated encapsulates encapsulating enclosed enclosing " +
  "encode encoded encoder encoders encodes encoding encodings encounter encountered encountering encounters encourage encouraged encourages encrypt " +
  "encrypted encrypting encryption end ended endian endianness endif ending endings endless endorse endpoint endpoints ends energy enforce enforced " +
  "enforcement enforces enforcing engine engineering engines enhanced enhancement enough enqueue ensure ensured ensures ensuring enter entered entering " +
  "enters entire entirely entities entity entries entropy entry entrypoint enum enumerate enumerated enumerates enumeration enums env envelope environ " +
  "environment environments eof ephemeral epilog epoch eps epsilon equal equality equally equals equation equations equiv equivalence equivalent " +
  "equivalently equivalents erase err errno erroneous erroneously error errored errors escape escaped escapes escaping especially essential essentially " +
  "est establish established establishing estimate estimated estimates estimating estimation estimator eta etag etc etingof euler eval evaluate evaluated " +
  "evaluates evaluating evaluation evaluations even evenly event eventloop events eventual eventually ever every everyone everything everywhere evict " +
  "eviction evidence exact exactly examine examined example examples exc exceed exceeded exceeding exceeds excellent except exception exceptional " +
  "exceptions excess excessive exchange exchanged exchanging exclamation exclude excluded excludes excluding exclusion exclusive exclusively exclusivity " +
  "exe exec executable executables execute executed executes executing execution executions executor exercise exercised exercises exercising exhaust " +
  "exhausted exhausting exhaustion exhaustive exif exist existed existence existing exists exit exited exiting exits exotic exp expand expanded expanding " +
  "expands expandtab expansion expansions expect expectation expectations expected expecting expects expense expensive experience experiment experimental " +
  "experiments expiration expire expired expires expiry explain explained explaining explanation explicit explicitly explode exploded explore explored " +
  "explosion exponent exponential exponentially exponentiation exponents export exported exporter exporting exports expose exposed exposes exposing " +
  "exposure expr express expressed expressing expression expressions exprs ext extend extended extending extends extensibility extensible extension " +
  "extensions extensive extensively extent extents exterior extern external externally extra extract extracted extracting extraction extracts extraneous " +
  "extrapolate extras extrema extreme extremely extrude extruded extrusion eye ezdxf face faces facilitate facilitates facilities facility facing fact " +
  "factor factored factorial factorials factories factorization factors factory fade fail failed failing fails failure failures fair fairly fake fall " +
  "fallback fallbacks falling falls false falsy familiar families family famous fancy far farthest fashion fast faster fastest fastmath fatal fault " +
  "faulthandler faulty favor favors favour fbs fds feasibility feasible feature features fed fee feed feedback feeding feeds feel feels fence fetch " +
  "fetched fetches fetching few fewer ffffff ffi ffmpeg fft fiber field fieldname fields fifth fig figure figures figuring file filehandle filelock " +
  "filename filenames fileno fileobj filepath filepaths files filesize filesystem filesystems filething fill filled fillet filling fills filter filtered " +
  "filtering filters final finalization finalize finalized finalizer finalizers finalizing finally find finder finders finding finds fine finer " +
  "fingerprint fingerprints finish finished finishes finishing finite fire fired fires first fit fits fitted fitting five fix fixed fixer fixes fixing " +
  "fixture fixtures fixup flag flagged flags flaky flash flat flatten flattened flattening flattens flavor flavors flavours flex flexibility flexible " +
  "flip flipped flipping flips float floating floats floor floordiv flow flows flush flushed flushes flushing fly fmax fmin fmt fname fnmatch focal focus " +
  "focused focuses focusing fold folded folder folders folding follow followed following follows font fonts fonttools foo foobar footer footprint for " +
  "forall forbid forbidden force forced forces forcibly forcing foreground foreign forest forever forget fork forked forking forkserver form formal " +
  "formally format formats formatted formatter formatters formatting formed former formerly forming forms formula formulae formulas formulation fortran " +
  "forward forwarded forwarding forwards found four fourth fperez fps frac fraction fractional fractions fragile fragment fragments frame framebuffer " +
  "framerate frames framework frameworks framing free freed freedom freeform freeimage freeing freely frees freevar freeze freq freqs frequencies " +
  "frequency frequent frequently fresh freshly friendly friends from fromstring front frontend frontends frontier frozen frozenset frozensets fsspec " +
  "fstat ftp fulfill full fullname fullscreen fully fun func funcdef funcname funcs function functional functionality functionally functions functools " +
  "fundamental fundamentally funny furnished further fuse fused fusion future futures fuzzy fvar gael gain gained gains gamma gap gaps garbage gate gated " +
  "gather gathered gaussian gave gcc gcloud gdb gen general generalization generalize generalized generalizes generally generate generated generates " +
  "generating generation generations generator generators generic generically generics genuine genuinely geometric geometry get getattr getelementptr " +
  "getitem getitems gets getter getters gettext getting giant gid gif gil git github give given gives giving glass glibc glob global globally globals " +
  "globbing glsl glue glyf glyph glyphname glyphs glyphset goal goes going gold golden gone gonna good google got goto gotten governed governing gpu grab " +
  "graceful gracefully grade gradient gradients gradually grain grammar grant granted grants granularity graph graphic graphical graphics graphs graphviz " +
  "grave gray grayscale great greater greatest greatly greedily greedy green greenlet greenlets grep grey grid grids group grouped grouping groups grow " +
  "growing grown grows growth guarantee guaranteed guaranteeing guarantees guard guarded guarding guards guess guessed guessing gufunc gui guid guidance " +
  "guide guidelines guiding gvar gzip hack hackish hacks hacky had hadn half halfway halt halves hand handed handful handing handle handled handler " +
  "handlers handles handling hands handshake handy hang hanging hangs happen happened happening happens happily happy hard hardcode hardcoded harder " +
  "hardness hardware harmful harmless harmonic harness has hasattr hash hashable hashed hashes hashing hashlib hasn hatch hatching have haven having head " +
  "header headers heading heads heap heapq heaps heart heavily heavy heavyweight height heights held helderijs helix hello help helper helpers helpful " +
  "helping helps hence here hereby hermitian heterogeneous heuristic heuristics hex hexadecimal hexagonal hhea hidden hide hides hiding hierarchical " +
  "hierarchy high higher highest highlight highlighted highlighter highlighting highlights highly hint hinting hints his hist histogram historic " +
  "historical historically history hit hits hitting hmtx hold holder holders holding holds hole holes home homogeneous honor honored honors hood hook " +
  "hooked hooks hop hope hopefully horizontal horizontally horrible horse host hosted hostile hosting hostname hostnames hosts hot hour hours hover how " +
  "however href htest htk html http httplib https httpx hub huge huggingface hull human hundred hundreds hurt hybrid hyperbolic hypergeometric hyphen " +
  "hyphens hypothesis hypothetical ibis icon idea ideal ideally ideas idempotent identical identically identifiable identification identified identifier " +
  "identifiers identifies identify identifying identities identity idiom idioms idle idlelib ids idx ifdef iff ifndef iframe ignorable ignore ignored " +
  "ignores ignoring illegal illustrate illustrated illustrates imag image imageio images imaginary imagine img immediate immediately immortal immutable " +
  "imp impact impacts imperial impersonate impl implement implementation implementations implemented implementing implements implicit implicitly implied " +
  "implies imply implying import importable importance important importantly importation imported importer importers importing importlib imports impose " +
  "imposed imposes impossible imprecise imprecision improperly improve improved improvement improvements improves improving inaccessible inaccurate " +
  "inactive inappropriate inc inch inches incident include included includes including inclusion inclusive incoming incompatibility incompatible " +
  "incomplete inconsistencies inconsistency inconsistent incorporates incorrect incorrectly increase increased increases increasing increasingly incref " +
  "increment incremental incrementally incremented incrementing increments incur incurred incurs ind indeed indefinite indefinitely indent indentation " +
  "indented indenting indents independent independently index indexed indexes indexing indicate indicated indicates indicating indication indicator " +
  "indice indices indirect indirection indirectly indistinguishable individual individually induce induced induces inefficient inefficiently inequality " +
  "inevitably inexact inf infeasible infer inference inferencing inferior inferred inferring infers infinite infinitely infinities infinity influence " +
  "influenced influences info inform information informational informative infos infrastructure infrequently infs infty ing inherent inherently inherit " +
  "inheritance inherited inheriting inherits init initial initialisation initialise initialised initialization initialize initialized initializer " +
  "initializers initializes initializing initially initiate initiated inject injected injecting injection injects inline inlined inlining inner innermost " +
  "inode inout inplace input inputhook inputs insane insecure insensitive insert inserted inserting insertion inserts inside insist insists inspect " +
  "inspected inspecting inspection inspects inspired inst instability install installation installations installed installer installing installs instance " +
  "instances instant instantiate instantiated instantiates instantiating instantiation instantly instead instr instruction instructions instructs " +
  "instrument instrumentation insufficient int intact integer integers integral integrals integrate integrated integrates integrating integration " +
  "integrations integrity intelligence intelligent intelligently intend intended intensity intent intention intentional intentionally inter interact " +
  "interacting interaction interactions interactive interactively intercept intercepted interchange interest interested interesting interface interfaces " +
  "interfere interference interfering interior interleave interleaved intermediary intermediate intern internal internally internals international " +
  "interned internet interning interoperability interpolate interpolated interpolates interpolating interpolation interpret interpretation interpreted " +
  "interpreter interpreters interpreting interprets interrupt interrupted intersect intersected intersecting intersection intersections intersects " +
  "interspersed interval intervals intervening into intp intra intrinsic intrinsics introduce introduced introduces introducing introduction introspect " +
  "introspected introspecting introspection ints intuitive intuitively invalid invalidate invalidated invalidation invariant invariants inverse inverses " +
  "inversion invert inverted inverting investigate invisible invocation invocations invoke invoked invokes invoking involve involved involves involving " +
  "inward ipykernel ipython irrational irreducible irregular irrelevant irrespective isin isinf isinstance isinstanceable isn isnan isolate isolated " +
  "isolates isolation isomorphic isomorphism isomorphisms issubclass issue issued issuer issues issuing isup italic item items itemsize iter iterable " +
  "iterables iterate iterated iterates iterating iteration iterations iterative iteratively iterator iterators itertools its itself ivar javascript jedi " +
  "jit jitted job joblib jobs join joined joining joins joint joints jpeg jpg json jump jumps junction junk jupyter just justification justified justify " +
  "jwt kappa keep keepdims keeping keeps kept kern kernel kernels kerning key keybinding keyboard keyed keyframe keypress keys keyword keywords kick kill " +
  "killed killing kills kind kinda kinds kink knot knots know knowing knowledge known knows kth kwarg kwargs kwds kws label labeled labeling labelled " +
  "labels lack lacking lacks lag laid lambda lambdas land landing lands landscape lang language languages lapack large largely larger largest last late " +
  "latency later latest latex latin latitude latter lattice launch launched launcher launches launching law layer layers layout layouts lazily lazy lbnd " +
  "ldexp ldots lead leader leading leads leaf leafs leak leakage leaked leaking leaks leap learn learning least leave leaves leaving left leftmost " +
  "leftover leg legacy legal legit legitimate legitimately len length lengths lenient leq less lesser let lets letter letters letting level levels " +
  "leverage leveraged leverages leveraging lexer lexers lexical lexically lexicographic lexicographically lhs lib libc libcurl libdevice libraries " +
  "library librosa libs license licensed lie lies lieu life lifecycle lifetime lift lifted lifting ligature ligatures light lighter lighting lightweight " +
  "like likelihood likely likes likewise limit limitation limitations limited limiter limiting limits linalg line linear linearly linecache linefeed " +
  "lineinfo lineno linenos linenumber lines linesep linetype linetypes lineweight lineweights linewidth link linkage linked linker linking links linspace " +
  "linter linux list listbox listed listen listener listeners listening listens listing listings lists literal literally literals literature little live " +
  "lived liveness lives living llvm llvmlite load loaded loader loaders loading loads loc local locale localhost localize localized locally locals locate " +
  "located locating location locations locator locators lock locked locking locks loft log logarithm logarithmic logfile logged logger loggers logging " +
  "logic logical logically login logits logo logs loky lone long longdouble longer longest longitude longs look lookahead looked looking looks lookup " +
  "lookups loop looping loops loose loosely looser lose loses losing loss lossless losslessly lossy lost lot lots low lower lowercase lowercased lowered " +
  "lowering lowers lowest lsb lst luck luminance lxml lzma mac machine machinery machines macro macros made mag magenta magic magics magictoken magnitude " +
  "magnitudes mail mailto main mainloop mainly maintain maintainability maintained maintaining maintains maintenance major majority make makes making mal " +
  "malformed malicious maliciously malloc man manage managed management manager managers manages managing mandatory mangle mangled mangling manifest " +
  "manim manipulate manipulated manipulating manipulation manipulations manner mantissa manual manually many map mapped mapper mapping mappings maps " +
  "margin marginally margins mark markdown marked marker markers marking marks markup marshmallow mask masked masking masks mass massive master masters " +
  "mat match matched matcher matches matching material materialized materials math mathbb mathematical mathematically mathematics mathrm matmul " +
  "matplotlib matrices matrix matte matter matters max maxdepth maximal maximize maximizes maximum maxlevel maxp maxpower maxsize may maybe mbcs mean " +
  "meaning meaningful meaningfully meaningless meanings means meant meantime measure measured measurement measurements measures measuring mechanical " +
  "mechanism mechanisms media median medium meet meets mel mem member members membership meminfo memmap memmapped memmapping memmaps memo memoization " +
  "memoize memoized memoizing memory memoryview memoryviews mention mentioned mentions menu menus merely merge merged merges mergesort merging mesh " +
  "meshes meson mess message messages messaging messing messy met meta metaclass metaclasses metadata metahint metal metavar meter meters meth method " +
  "methods metric metrics microsecond microseconds mid middle midi midnight midpoint might migrate mildly millimeter millisecond milliseconds mime " +
  "mimetype mimic mimicking mimics min mind minima minimal minimize minimized minimizes minimizing minimum minor minus minute minutes mirror mirrored " +
  "mirroring mirrors misc miscellaneous misleading mismatch mismatched mismatches mismatching misplaced miss missed misses missing mistake mistaken mix " +
  "mixed mixin mixing mixture mkdir mmap mob mobject mobjects mock mocked mocking mocks mod mode model modeled modeling modelled models modelspace modern " +
  "moderngl modes modification modifications modified modifier modifiers modifies modify modifying modin modname modular modularity modulate module " +
  "modulename modules modulo modulus moment monic monitor monitoring monkey monkeypatch mono monochrome monospace monospaced monotonic monotonically " +
  "month months more morx most mostly motion mount mounted mounting mounts mouse move moved movement moves moveto movie moving mpf mpmath mro msg msgpack " +
  "mtext mtime mtu much mul mult multi multibyte multidimensional multiedge multiedges multigraph multigraphs multiline multilingual multipart multipath " +
  "multiple multiples multiplication multiplicative multiplicities multiplicity multiplied multiplier multiply multiplying multiprocessing multithreaded " +
  "munging music musl musllinux must mutable mutate mutated mutates mutating mutation mutations mutex mutual mutually mypy myself naive naively name " +
  "named namedtuple namedtuples namely names namespace namespaced namespaces naming nan nanocct nanoseconds nans nargs narrow narrowed narrower narrowing " +
  "narrows narwhals nasty native natively natural naturally nature navigate navigating navigation nbr nbrs nbsp nbunch nbytes ndarray ndarrays ndigits " +
  "ndim ndimage nditer near nearest nearly necessarily necessary need needed needing needlessly needs neg negate negated negation negative negatives " +
  "neglected negligible negotiation neighbor neighborhood neighboring neighbors neither nest nested nesting nests net netloc network networking networks " +
  "networkx neural neutral never new newer newest newline newlines newly next nice nicely nicer njit nobody nocover node nodelist nodes nogil noinline " +
  "noinspection noise noisy nominal non nonce none nonempty nonetheless nonexistent nonlinear nonlocal nonnegative nonsense nonstandard nontrivial " +
  "nonzero noop nopython noqa nor norm normal normalesup normalise normalised normalization normalize normalized normalizes normalizing normally normals " +
  "norms nose not notable notably notation note notebook notebooks noted notes nothing notice noticeable notification notified notify noting notion now " +
  "npz nth null nullable nulls num numba number numbered numbering numbers numerator numeric numerical numerically numerous numpy obey obj object " +
  "objectmode objects objmode objs oblique obscure observation observations observe observed obsolete obtain obtained obtaining obvious obviously " +
  "occasionally occupied occur occurred occurrence occurrences occurring occurs oct octal octave octaves octet octets odd off offending offer offered " +
  "offering offers official officially offline offset offsets often oid okay old older oldest omega omit omits omitted omitting once one oneof onerror " +
  "ones ongoing online only onnx onnxruntime onset onto onwards opacity opaque opcode opcodes open opened opener opengl opening openpyxl opens openssl " +
  "operand operands operate operates operating operation operations operator operators opinion opinionated opportunities opportunity opposed opposite ops " +
  "opset opsets opt opted optical optimal optimally optimisation optimised optimization optimizations optimize optimized optimizer optimizers optimizes " +
  "optimizing optimum option optional optionally options optparse opts orange orbit ord order ordered ordering orderings orders ordinal ordinary org " +
  "organization organized orient orientation orientations oriented orig origin original originally originate originated originates originating origins " +
  "orphaned ortho orthogonal orthographic orthonormal other others otherwise ought our ours ourselves out outcome outcomes outdated outer outermost " +
  "outfile outgoing outliers outline outlined outlines outlive output outputs outputting outright outside outstanding outward outwards over overall " +
  "overcome overdetermined overflow overflowed overflowing overflows overhead overkill overlap overlapping overlaps overlay overline overload overloaded " +
  "overloading overloads overly overridable overridden override overriden overrides overriding overview overwrite overwrites overwriting overwritten owed " +
  "own owned owner ownership owning owns pack package packaged packages packaging packed packer packet packets packing pad padded padding pads page pager " +
  "pages pagination paginator paging paid paint pair paired pairing pairs pairwise palette palettes pandas pane panel paper papers paperspace parabola " +
  "paradigm paragraph paragraphs parallel parallelism param parameter parameterization parameterized parameters parametric parametrization parametrized " +
  "params paren parens parent parentheses parenthesis parents parfor parfors parity parquet parsable parse parsed parser parsers parses parsing parso " +
  "part partial partially partials participate particular particularly parties partition partitioned partitioning partitions partly parts party pass " +
  "passable passed passes passing passphrase password passwords past paste pasted pasting patch patched patches patching path pathlib pathname pathnames " +
  "pathological paths pattern patterns pause paused pay paying payload payloads pbr pdb pdf peak peaks pedagogical peer pen penalize penalty pending pens " +
  "people pep per perceived percent percentage percentile perfect perfectly perform performance performant performed performing performs perhaps " +
  "perimeter period periodic periodically periods perky permanent permanently permissible permission permissions permissive permit permits permitted " +
  "permitting permutation permutations permute permuted perpendicular perpetual persist persisted persistence persistent persisting persists person " +
  "personal persons perspective pertaining phase phases phi phrase phrases physical physically pick picked picking picklable pickle pickleable pickled " +
  "pickler pickles pickling picks picky picture pictures pid piece pieces pillow pin ping pinned pinning pins pip pipe piped pipeline pipes piping pitch " +
  "pith pivot pixel pixels place placed placeholder placeholders placement placements places placing plain plaintext plan planar plane planes platform " +
  "platforms plausible play playback played player players playing plays please plist plot plots plotted plotting plt plu pluggable plugin plugins plural " +
  "plus png point pointed pointer pointers pointing pointless points pointwise polar polars pole poles policies policy poll polling polls polluting poly " +
  "polygon polygons polyhedron polyline polylines polynomial polynomials polyval pooch pool pooling pools poor poorly pop popped popping pops popular " +
  "populate populated populates populating population popup port portability portable ported portion portions ports pos position positional positionally " +
  "positioned positioning positions positive positives posix possibilities possibility possible possibly post posting postpone postponed potential " +
  "potentially pow power powerful powers pprint practical practically practice pragma prange pre preamble prec precede preceded precedence precedent " +
  "precedes preceding precise precisely precision precisions precompute precomputed pred predates predecessor predecessors predefined predicate " +
  "predicates predict predictable predicted predicting prediction predictions prefer preferable preference preferences preferential preferentially " +
  "preferred preferring prefers prefix prefixed prefixes prefixing preliminary preload premature prematurely prep preparation prepare prepared prepares " +
  "preparing prepend prepended prepending prepends preprocess preprocessing preprocessor prereleases prescribed presence present presentation presented " +
  "presently presents preservation preserve preserved preserves preserving preset presigned press pressed presses pressing pressure presumably presumed " +
  "pretend pretrained pretty prev prevent prevented preventing prevents preview previous previously price primarily primary prime primes primitive " +
  "primitives principal principle print printable printed printer printf printing prints prior priorities prioritize priority privacy private " +
  "privateuseone probabilities probability probable probably probe probing problem problematic problems probs procedure proceed proceeding proceeds " +
  "process processed processes processing processor processors prod produce produced producer produces producing product production products profile " +
  "profiled profiler profiles profiling prog progid program programmatic programmatically programmer programming programs progress progressbar " +
  "progression progressive progressively prohibit prohibited prohibits project projected projecting projection projections projects promise promises " +
  "promote promoted promotes promotion prompt prompts prone proof propagate propagated propagates propagating propagation proper properly properties " +
  "property propget proportion proportional proportions proposal propose proposed propput propputref proprietary props protect protected protecting " +
  "protection protects proto protobuf protocol protocols prototype prototypes provably prove proved proven provenance proves provide provided provider " +
  "providers provides providing provisional proxied proxies proxy prune pruned pruning pseudo psutil ptr pts public publication publicity publicly " +
  "publish published publishes publishing pull pulled pulling pulls punctuation pure purely purpose purposefully purposes push pushed pushes pushing put " +
  "puts putting pwd pxd pyarrow pyc pycon pydoc pyfunc pyglet pygments pylab pylint pyobject pypi pyplot pypy pyrefly pyright pyspark pytest python " +
  "pythonic pythonw pytorch pytype pyver quad quadrant quadratic quadrature quadrilateral quads qualified quality qualname quant quantile quantities " +
  "quantity quantization quantize quantized quantizer quantizes quarter quaternion queried queries query querying question questions queue queued queues " +
  "quick quicker quickly quicksort quiet quietly quirk quit quite quo quota quotation quote quoted quotes quotient quoting race races radial radians " +
  "radii radius raise raised raiser raises raising ran randfunc random randomization randomized randomly randomness range ranges ranging rank ranks " +
  "rapidly rare rarely raster rate rates rather ratio rational rationale ratios ravel raw rawmode ray rcond reach reachability reachable reached reaches " +
  "reaching reacquire read readability readable reader readers readily reading readline readonly reads ready real realistic reality realize really " +
  "rearrange rearrangement reason reasonable reasonably reasoning reasons reassign reassigned reassigning reassignment reauth rebase rebuild rebuilds " +
  "rebuilt rec recalculate recalculated recall recarray receive received receiver receives receiving recent recently recipe recipient reciprocal reclaim " +
  "recognise recognised recognition recognize recognized recognizes recommend recommendation recommended recommends recompute recomputed reconstruct " +
  "reconstructed reconstructing reconstruction record recorded recording recordings records recourse recover recovered recovers recovery recreate " +
  "recreated rect rectangle rectangles rectangular recurrence recurse recurses recursing recursion recursive recursively recycled red redefine redefined " +
  "redefines redefinition redirect redirected redirecting redirection redirects redistribute redo redraw reduce reduced reducer reducers reduces reducing " +
  "reduction reductions redundancy redundant reentrancy reentrant ref refactor refactored refactoring refcount refcounted refcounting refcounts refct " +
  "refer reference referenced references referencing referer referred referring refers refine refined refinement refining reflect reflected reflecting " +
  "reflection reflects reformat refresh refreshed refreshes refreshing refs refuse refused refuses refusing regard regarding regardless regards " +
  "regenerate regex regexes regexp region regional regions register registered registering registers registration registrations registries registry " +
  "regression regular regularization regularly reject rejected rejecting rejection rejects rel relabel relabeled relabeling related relating relation " +
  "relations relationship relationships relative relatively relax relaxed release released releases releasing relevant reliability reliable reliably " +
  "relied relies reload reloadable reloaded reloading reloads relocated rely relying rem remain remainder remaining remains remap remapped remapping " +
  "remember remembers remote removable removal remove removed removes removing rename renamed renames renaming render renderable renderables rendered " +
  "renderer rendering renders reopen reorder reordered reordering rep repair reparse repeat repeatability repeatable repeated repeatedly repeating " +
  "repeats repetition repetitions repl replace replaced replacement replacements replaces replacing replay replicate replicated replicates reply repo " +
  "report reported reporting reports repos repositories repository repr represent representable representation representations representative represented " +
  "representing represents reproduce reproduced reproducer reproduces reproducible reproducing reprs req request requested requesting requests require " +
  "required requirement requirements requires requiring requisite reraise rerun res resample resampling rescale rescaled rescaling research resemble " +
  "resembles resembling reserve reserved reset resets resetting reshape reshaped reshaping reside resident resides residing residual residuals residue " +
  "resilient resistance resize resized resizing resolution resolutions resolve resolved resolver resolves resolving resort resource resources resp " +
  "respect respected respecting respective respectively respects respond responded responds response responses responsibility responsible rest restart " +
  "restarted restarting restore restored restores restoring restrict restricted restriction restrictions restrictive restricts restype result resultant " +
  "resulted resulting results resume resumed resumes resuming ret retain retained retaining retains retina retried retries retrieval retrieve retrieved " +
  "retrieves retrieving retry retryable retrying return returncode returned returning returns retval reusable reuse reused reuses reusing rev reveal " +
  "revealed reverse reversed reversing revert reverted reverts review revision revisions revisit revoked rewind rewiring rewrite rewrites rewriting " +
  "rewritten rfc rgb rgba rgbas rhs rich rid right rightmost rights rigorous ring rings risk risks rnd rng roaming robust robustness role roles roll " +
  "rollback rolled rolling room root rooted roots rotary rotate rotated rotates rotating rotation rotations rough roughly roughness round rounded " +
  "rounding roundoff rounds roundtrip roundtripping route routed routes routine routines routing row rows rrggbb rsplit rst rtol rtype ruff rule ruled " +
  "rules ruleset run runner running runs runtime runtimes sadly safe safeguard safely safer safest safetensors safety sagitta said sake salt same samp " +
  "sample sampled samplerate samples sampling sandbox sane sanitize sanitized sanitizer sanity sans satisfied satisfies satisfy satisfying saturated " +
  "saturation save saved saves saving savings saw say saying says scalar scalars scale scaled scales scaling scan scanned scanner scanning scatter " +
  "scenario scenarios scene scenes schedule scheduled scheduler scheduling schema schemas scheme schemes scientific scipy scl scope scoped scopes scoping " +
  "score scores scratch screen screenshot screw script scripts scroll scrollable scrollbar scrolled scrolling scrolls sdist sdk seal seamlessly search " +
  "searched searches searching searchsorted sec second secondary seconds secret secrets secs section sections secure securely security sed see seealso " +
  "seed seeded seeds seeing seek seekable seeking seeks seem seemingly seems seen sees segfault segfaults segment segmentation segmented segments sel " +
  "select selectable selected selecting selection selector selectors selects self selfloop selfloops sell semantic semantically semantics semaphore " +
  "semaphores semi semicolon semicolons semitone send sender sendfile sending sends sense sensible sensitive sent sentence sentinel sentinels sep " +
  "separate separated separately separates separating separation separator separators seq sequence sequences sequential sequentially serial serialisation " +
  "serialised serializable serialization serialize serialized serializer serializes serializing series serve served server servers serves service " +
  "services serving session sessions set setattr setdefault setitem setitems sets settable setter setters setting settings setup setuptools seven several " +
  "severe sha shader shaders shadow shadowed shadowing shadows shaft shall shallow shallowly shape shaped shapes shaping shard share shared shares " +
  "sharing sharp she shear sheet shell shells shift shifted shifting shifts shim ship shipped ships shoot short shortcut shortcuts shorten shorter " +
  "shortest shorthand shot should shouldn show showed showing shown shows shrink shrinking shrug shuffle shut shutdown shuts shutting sibling siblings " +
  "side sidecar sides sig sigh sigma sigmoid sign signal signalling signals signature signatures signed signedness signer signers significant " +
  "significantly signifies signify signifying signing signs silence silenced silent silently silly sim similar similarities similarity similarly simple " +
  "simpler simplest simplicity simplification simplifications simplified simplifies simplify simplifying simplistic simply simulate simulated simulates " +
  "simulation simulator simultaneous simultaneously sin sinc since sine single singleton singletons singular singularities singularity sinh sink sit site " +
  "sites sits sitting situation situations six size sized sizeof sizes sketch skew skewed skip skipped skipping skips slash slashes sleep slice sliced " +
  "slices slicing slide sliding slight slightly slope slot slots slow slowdown slower slowest slowly slows small smaller smallest smart smarter smoke " +
  "smooth smoothing smoothly snap snapshot snapshots snippet snippets social sock socket sockets soft softmax software sole solely solid solids solution " +
  "solutions solve solved solver solvers solves solving some somebody somehow someone something sometime sometimes somewhat somewhere soon sooner " +
  "sophisticated sort sortable sorted sorting sorts sound soundfile source sourcecode sourced sources space spaced spaces spacing spam span spanning " +
  "spans sparse spatial spawn spawned spawning spawns speaking spec special specialised specialization specializations specialize specialized specially " +
  "specific specifically specification specifications specified specifier specifiers specifies specify specifying specs spectral spectrogram spectrum " +
  "speech speed speeding speeds speedup spell spelled spelling spellings spells spend spent sphere spherical sphinx spin spinner spiral spline splines " +
  "split splitlines splits splitter splitting spot spread spurious sql sqlframe sqrt square squared squares squeeze squeezed squeezing src ssh ssl " +
  "stability stable stack stacked stacking stacklevel stacks stacktrace stage stages stale stall stamp stand standalone standard standardized standards " +
  "standing stands star starred start started starting starts startup stash stashed stat state stated stateful stateless statement statements states " +
  "static statically staticmethod stating statistic statistics stats status stay stays std stderr stdin stdio stdlib stdout steal stem stems stencil step " +
  "stepped stepping steps stereo stft stick still stmt stock stolen stop stopped stopping stops storage store stored stores storing str straight " +
  "straightforward strange strategies strategy stray stream streamed streaming streams strength stress stretch stretched stretches stretching strict " +
  "stricter strictly strictness stride strided strides strike strikethrough string stringified stringify strings strip stripped stripping strips stroke " +
  "strokes strong stronger strongly strs struct structs structural structurally structure structured structures stub stubs stuck study stuff stupid style " +
  "styled styles stylesheet styling sub subarray subarrays subclass subclassed subclasses subclassing subcommand subcommands subdir subdirectories " +
  "subdirectory subdirs subdivide subdivision subexpression subexpressions subfolder subgraph subgraphs subhint subject sublicense submit submitted " +
  "submitting submobject submobjects submodule submodules subnormal subok suboptimal subpackage subpackages subparts subpath subprocess subprocesses " +
  "subroutine subroutines subsampling subscript subscriptable subscripted subscripting subscription subscriptions subscripts subsection subsequence " +
  "subsequent subsequently subset subseteq subsets subspace substantial substantially substitute substituted substituting substitution substitutions " +
  "substrate substring substrings subtable subtables subtitle subtitles subtle subtract subtracted subtracting subtraction subtree subtrees subtype " +
  "subtypes succ succeed succeeded succeeds success successful successfully successive successively successor successors such suck suffer suffice " +
  "suffices sufficient sufficiently suffix suffixed suffixes suffixing sugar suggest suggested suggesting suggestion suggestions suggests suitable suite " +
  "suited suites sum summarization summarize summarized summary summation summed summing sums super superclass superclasses superficially superfluous " +
  "superior superscript superset supplementary supplied supplies supply supplying support supported supporting supports suppose supposed suppress " +
  "suppressed suppresses suppressing suppression supress sure surely surface surfaces surprising surprisingly surrogate surrogateescape surrogates " +
  "surround surrounded surrounding survey survive survives surviving suspect suspend suspended svd svg swallow swap swapped swapping swaps sweep switch " +
  "switched switches switching sym symbol symbolic symbols symlink symlinks symmetric symmetries symmetrize symmetry sympy sync synced synchronization " +
  "synchronize synchronized synchronizing synchronous synchronously synonym syntactic syntactically syntax syntaxes synthesize synthesized synthetic sys " +
  "syscall syscalls sysconfig system systems tab table tables tabs tabsize tabular tag tagged tagger tagging tags tail take taken takes taking talk " +
  "talking tall tampered tan tangency tangent tangents tangible tanh taper tar tarfile target targeted targeting targets task tasks tau team teardown " +
  "technical technically technique teeth tell telling tells temp tempdir temperature tempfile template templated templates templating tempo temporal " +
  "temporaries temporarily temporary temps temptation ten tend tends tens tensor tensordot tensors term terminal terminals terminate terminated " +
  "terminates terminating termination terminator terminators terms terrible tessellation test testcase tested tester testers testing tests testsetup " +
  "testsuite tex text texts textual texture textured textures textwrap than thanks that the their them theme themes themselves then theorem theoretical " +
  "theoretically theory there thereby therefore thereof thermal these theta they thickness thin thing things think thinking thinks third this thorough " +
  "those though thought thousands thread threaded threading threads threadsafe three threshold thresholds through throughout throughput throw throwing " +
  "thrown throws thumbnail thus tick ticket ticks tie tied ties tiff tight tightened tightly tilde tile tiled tiles till time timed timedelta timedeltas " +
  "timeit timeout timeouts timer timers times timestamp timestamps timezone timing timings tint tiny tip tips title titles tkinter tmp tmpdir tobytes " +
  "toctree today todo tofile together toggle toggled token tokenization tokenize tokenized tokenizer tokenizing tokens tol told tolerance tolerances " +
  "tolerant tolerate tolist too took tool toolbar tooling toolkit tools top topic topics toplevel topmost topological topologically topology torch torus " +
  "total totally touch touches touching toward towards tower tqdm trac trace traceback tracebacks traced traces tracing track tracked tracker tracking " +
  "tracks trade traditional traffic trailer trailers trailing train trained training trait traits trans transaction transcribed transfer transferred " +
  "transferring transfers transform transformation transformations transformed transformer transformers transforming transforms transient transition " +
  "transitions transitive transitively translate translated translates translating translation translations transmission transmitted transparency " +
  "transparent transparently transport transports transpose transposed transposes transposing transposition trap trapezoidal trapped travel traversable " +
  "traversal traverse traversed traverses traversing treat treated treating treatment treats tree trees trial triangle triangles triangular triangulated " +
  "triangulation trick tricks tricky trie tried tries trigger triggered triggering triggers trim trimmed trimming trims trio trip triple triples triplet " +
  "triplets trivial trivially trouble troubleshooting true truly trumpet trunc truncate truncated truncates truncating truncation trust trusted truth " +
  "truthy try trying tty ttype tune tuned tuning tup tuple tuples turn turned turning turns tutorial tweak tweaks twice twist two txt typ type " +
  "typechecker typecode typed typedef typedefs typeinfo typelib typelibs typemap typename typeof typer types typeset typeshed typevars typical typicality " +
  "typically typing typo tzinfo ubuntu ucs uds ufunc ufuncs ugly uid uint ultimate ultimately umask unable unaffected unaligned unambiguous unambiguously " +
  "uname unannotated unary unassigned unauthorized unavailable unavoidably unbiased unbound unbounded unboxing unbuffered uncached uncallable uncaught " +
  "unchanged unchecked unclear unclosed uncomment uncommon uncompressed unconditional unconditionally und undeclared undef undefined under underflow " +
  "undergone underline underlying underneath underscore underscores understand understanding understands understood undesirable undesired undirected undo " +
  "undocumented undoing undone unencoded unencrypted unequal unerased unescape unescaped uneven unexpected unexpectedly unfinished unformatted " +
  "unfortunate unfortunately unhandled unhashable unicode unified uniform uniformly unify unignorable unilaterally unimplemented unimportable " +
  "uninitialized uninstall uninstalled unintended uninteresting unintuitive union unions unique uniquely uniqueness unit unitary units unittest unity " +
  "universal universe unix unknown unless unlike unlikely unlimited unlink unlinked unlinking unlinks unload unlock unmanageable unmasked unmatched " +
  "unmodified unnamed unnecessarily unnecessary unneeded unnormalized unoptimized unorderable unordered unpack unpacked unpacking unpacks unpadded " +
  "unparsable unparsed unpicklable unpickle unpickleable unpickled unpickler unpickling unpredictable unprocessed unqualified unquote unquoted " +
  "unreachable unreadable unrecognized unrecoverable unregister unregistered unrelated unreliable unresolved unresponsive unroll unrolled unsafe unscaled " +
  "unset unsigned unslotted unsorted unspecified unsquared unstable unstructured unsubscripted unsuitable unsupported untagged untested until untouched " +
  "untransformed untrusted untyped unusable unused unusual unwanted unweighted unwind unwrap unwrapped unwrapping upcast upcasts upcoming update updated " +
  "updater updaters updates updating upfront upgrade upgraded upgrades upgrading upload uploaded uploading uploads upon upper uppercase upsample upstream " +
  "upward upwards uri url urllib urlopen urlparse urls usability usable usage usages use usecase used useful useless uselessly usepackage user userid " +
  "username users uses using usual usually util utilities utility utilize utils uuid uvs val valid validate validated validates validating validation " +
  "validations validator validators validity vals valuable value valued values van vander vanilla vanish var vararg varargs variable variables variadic " +
  "variance variant variants variation variations varies variety various varname varoquaux vars vartype vary varying vcs vec vector vectorization " +
  "vectorize vectorized vectors vendor vendored venv ver verb verbatim verbose verbosity verification verified verifier verifies verify verifying versa " +
  "version versionadded versionchanged versioned versioning versions versus vertex vertical vertically vertices very vhea via viable vice video videos " +
  "view viewed viewer viewers viewing viewport viewports views vim violate violated violates violating violation violations virtual virtualenv virtue " +
  "visibility visible visit visited visiting visitor visits visual visualization visualize visually vital vocab vocabulary void voids vol volatile volume " +
  "volumes volumetric von vsync wait waited waiter waiters waiting waits wake wakeup walk walker walking walks wall want wanted wanting wants warm warn " +
  "warned warning warnings warns warp warrant was wasn waste wasting watch watcher wave waveform way ways wdth weak weakly weakref web website websocket " +
  "wedge week weekday weeks weight weighted weighting weights weird welcome well went were weren wght what whatever whatsoever wheel wheels when whence " +
  "whenever where whereas whereby wherever whether which whichever while whilst white whitelist whitespace whitespaces who whoever whole whom whose why " +
  "wide widely widen wider widest widget widgets width widths wild wildcard wildcards will win winding window windowed windowing windows wink wins wipe " +
  "wire wireframe wires wise wish with within without woken won word words work workaround workarounds workbook worked worker workers workflow working " +
  "workload workplane works worksheet worksheets workspace world worldwide worry worrying worse worst worth would wouldn wrap wraparound wrapped wrappee " +
  "wrapper wrappers wrapping wraps writable write writeable writer writers writes writing written wrong wrongly wrote wrt wss wut xdata xdeg xet xff xml " +
  "xor xref xterm xxx xyz yanked ydeg year years yellow yes yet yield yielded yielding yields you your yourself zdeg zero zeroed zeroes zeros zeroth zeta " +
  "zip zipfile zipped zlib zombie zone zoneinfo zones zoom " +
  "roman german human woman women man men mom dad mother father sister brother baby kid kids child children family friend friends guy guys girl boy " +
  "yesterday today tonight tomorrow morning afternoon evening night week weekend month monday tuesday wednesday thursday friday saturday sunday " +
  "january february april june july august september october november december summer winter spring fall lunch dinner breakfast food coffee water " +
  "kitchen house home room door window street city town country school college class teacher student doctor hospital office boss job jobs money bank " +
  "price cheap expensive buy bought sell sold pay paid car cars truck bus train plane flight trip travel hotel beach ocean river mountain tree trees " +
  "dog dogs cat cats bird fish horse cow animal animals happy sad angry mad tired hungry sick crazy funny weird awesome amazing beautiful pretty ugly " +
  "nice cool hot cold warm rain snow sun sunny weather love hate hope wish guess believe remember forgot forget thought felt feel feels talk talked " +
  "talking speak spoke speaking sing sang song songs music movie movies show shows game games play played playing watch watched listen listened hear " +
  "heard eat ate eating drink drank sleep slept walk walked drove drive driving flew fly swim ran rain rang rung cling clang queen quick quit quiet " +
  "quite mini many money mummy gem gems clean cleaning plan plane seed seeds dance dancing ants aunt cloud cloudy clothes shirt shoes phone phones " +
  "laptop picture pictures photo photos camera screen party birthday christmas holiday vacation gift wedding church god heart hand hands head face " +
  "eyes eye ear ears mouth nose arm leg foot feet hair body blood pain health medicine gym run running sport sports team win won lose lost "
).trim().split(" "))
