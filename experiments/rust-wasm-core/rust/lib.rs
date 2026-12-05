use hashbrown::HashMap as ProfiledHashMap;
use hashbrown::hash_map::Entry as ProfiledEntry;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::RefCell;
use std::collections::hash_map::RandomState;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};

struct TrackingAllocator;

static ALLOCATOR_LIVE_BYTES: AtomicU64 = AtomicU64::new(0);
static ALLOCATOR_PEAK_BYTES: AtomicU64 = AtomicU64::new(0);
static ALLOCATOR_ALLOCATION_CALLS: AtomicU64 = AtomicU64::new(0);
static ALLOCATOR_CUMULATIVE_ALLOCATED_BYTES: AtomicU64 = AtomicU64::new(0);
static ALLOCATOR_LAST_FAILURE_BYTES: AtomicU64 = AtomicU64::new(0);

#[global_allocator]
static GLOBAL_ALLOCATOR: TrackingAllocator = TrackingAllocator;

unsafe impl GlobalAlloc for TrackingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let pointer = unsafe { System.alloc(layout) };
        if !pointer.is_null() {
            allocator_add(layout.size());
        } else {
            allocator_failed(layout.size());
        }
        pointer
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let pointer = unsafe { System.alloc_zeroed(layout) };
        if !pointer.is_null() {
            allocator_add(layout.size());
        } else {
            allocator_failed(layout.size());
        }
        pointer
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe { System.dealloc(pointer, layout) };
        ALLOCATOR_LIVE_BYTES.fetch_sub(layout.size() as u64, AtomicOrdering::Relaxed);
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        let next = unsafe { System.realloc(pointer, layout, new_size) };
        if !next.is_null() {
            if new_size >= layout.size() {
                allocator_add(new_size - layout.size());
            } else {
                ALLOCATOR_LIVE_BYTES
                    .fetch_sub((layout.size() - new_size) as u64, AtomicOrdering::Relaxed);
            }
        } else {
            allocator_failed(new_size);
        }
        next
    }
}

fn allocator_failed(bytes: usize) {
    ALLOCATOR_LAST_FAILURE_BYTES.store(bytes as u64, AtomicOrdering::Relaxed);
}

fn allocator_add(bytes: usize) {
    ALLOCATOR_ALLOCATION_CALLS.fetch_add(1, AtomicOrdering::Relaxed);
    ALLOCATOR_CUMULATIVE_ALLOCATED_BYTES.fetch_add(bytes as u64, AtomicOrdering::Relaxed);
    let live = ALLOCATOR_LIVE_BYTES.fetch_add(bytes as u64, AtomicOrdering::Relaxed) + bytes as u64;
    let mut peak = ALLOCATOR_PEAK_BYTES.load(AtomicOrdering::Relaxed);
    while live > peak {
        match ALLOCATOR_PEAK_BYTES.compare_exchange_weak(
            peak,
            live,
            AtomicOrdering::Relaxed,
            AtomicOrdering::Relaxed,
        ) {
            Ok(_) => break,
            Err(next) => peak = next,
        }
    }
}

const AUTHORITY_JSON: &str = include_str!("../contract/authority.json");
const DIAGNOSTIC_LIMIT: usize = 1000;
const FEATURE_LIMIT: usize = 200_000;
const DEPTH_LIMIT: usize = 128;
const NODE_LIMIT: u64 = 300_000_000;
const STRING_CODE_UNIT_LIMIT: u64 = 2_000_000_000;
const COLLECTION_ROW_LIMIT: usize = 8_000_000;
const TOTAL_RECORD_LIMIT: u64 = 16_000_000;
const LOSSLESS_VALUE_BYTE_LIMIT: u64 = 8_000_000_000;
const ORDINAL_LIMIT: usize = 0xffff_fffe;
const WASM32_WIRE_BYTE_LIMIT: usize = 0xffff_fff0;

#[derive(Clone, Debug)]
enum Node {
    Null,
    Bool(bool),
    Number(f64),
    String(Vec<u16>),
    Array(Rc<Vec<Node>>),
    Object(Rc<Vec<(ObjectKey, Node)>>),
}

type ObjectKey = Rc<[u16]>;

impl Node {
    fn object(&self) -> Option<&[(ObjectKey, Node)]> {
        match self {
            Self::Object(value) => Some(value.as_slice()),
            _ => None,
        }
    }

    fn array(&self) -> Option<&[Node]> {
        match self {
            Self::Array(value) => Some(value.as_slice()),
            _ => None,
        }
    }

    fn string(&self) -> Option<&[u16]> {
        match self {
            Self::String(value) => Some(value),
            _ => None,
        }
    }

    fn number(&self) -> Option<f64> {
        match self {
            Self::Number(value) => Some(*value),
            _ => None,
        }
    }

    fn get(&self, key: &str) -> Option<&Node> {
        let key = key.encode_utf16().collect::<Vec<_>>();
        self.get_units(&key)
    }

    fn get_units(&self, key: &[u16]) -> Option<&Node> {
        self.object()?
            .iter()
            .find_map(|(candidate, value)| (candidate.as_ref() == key).then_some(value))
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
    references: Vec<Option<Node>>,
    object_keys: HashSet<ObjectKey>,
    nodes: u64,
    string_code_units: u64,
    accounted_bytes: u64,
    records: u64,
}

#[derive(Clone, Copy)]
enum WireContext {
    Root,
    Dataset,
    Collection(&'static str),
    Other,
}

#[derive(Clone)]
struct WireError {
    code: &'static str,
    message: String,
}

impl WireError {
    fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: "invalid-shape",
            message: message.into(),
        }
    }

    fn resource(message: impl Into<String>) -> Self {
        Self {
            code: "resource-limit",
            message: message.into(),
        }
    }
}

impl<'a> Reader<'a> {
    fn u8(&mut self) -> Result<u8, WireError> {
        let value = *self
            .bytes
            .get(self.at)
            .ok_or_else(|| WireError::invalid("Wire ended unexpectedly."))?;
        self.at += 1;
        Ok(value)
    }

    fn u32(&mut self) -> Result<usize, WireError> {
        let bytes: [u8; 4] = self
            .bytes
            .get(self.at..self.at + 4)
            .ok_or_else(|| WireError::invalid("Wire ended unexpectedly."))?
            .try_into()
            .map_err(|_| WireError::invalid("Invalid wire u32."))?;
        self.at += 4;
        Ok(u32::from_le_bytes(bytes) as usize)
    }

    fn f64(&mut self) -> Result<f64, WireError> {
        let bytes: [u8; 8] = self
            .bytes
            .get(self.at..self.at + 8)
            .ok_or_else(|| WireError::invalid("Wire ended unexpectedly."))?
            .try_into()
            .map_err(|_| WireError::invalid("Invalid wire f64."))?;
        self.at += 8;
        Ok(f64::from_le_bytes(bytes))
    }

    fn account(&mut self, bytes: u64) -> Result<(), WireError> {
        self.accounted_bytes = self
            .accounted_bytes
            .checked_add(bytes)
            .ok_or_else(|| WireError::resource("Lossless value byte budget exceeded."))?;
        if self.accounted_bytes > LOSSLESS_VALUE_BYTE_LIMIT {
            return Err(WireError::resource("Lossless value byte budget exceeded."));
        }
        Ok(())
    }

    fn reserve<T>(values: &mut Vec<T>, length: usize) -> Result<(), WireError> {
        values
            .try_reserve_exact(length)
            .map_err(|_| WireError::resource("Rust wire allocation failed."))
    }

    fn require_minimum(&self, count: usize, bytes_per_item: usize) -> Result<(), WireError> {
        let minimum = count
            .checked_mul(bytes_per_item)
            .ok_or_else(|| WireError::invalid("Wire length overflows address space."))?;
        if minimum > self.bytes.len().saturating_sub(self.at) {
            return Err(WireError::invalid("Wire ended unexpectedly."));
        }
        Ok(())
    }

    fn string(&mut self) -> Result<Vec<u16>, WireError> {
        let length = self.u32()?;
        if length > ORDINAL_LIMIT {
            return Err(WireError::resource("String exceeds ordinal limit."));
        }
        self.require_minimum(length, 2)?;
        self.string_code_units = self
            .string_code_units
            .checked_add(length as u64)
            .ok_or_else(|| WireError::resource("Input exceeds string limit."))?;
        if self.string_code_units > STRING_CODE_UNIT_LIMIT {
            return Err(WireError::resource("Input exceeds string limit."));
        }
        self.account(4 + 2 * length as u64)?;
        let mut value = Vec::new();
        Self::reserve(&mut value, length)?;
        for _ in 0..length {
            let bytes: [u8; 2] = self
                .bytes
                .get(self.at..self.at + 2)
                .ok_or_else(|| WireError::invalid("Wire ended unexpectedly."))?
                .try_into()
                .map_err(|_| WireError::invalid("Invalid wire u16."))?;
            self.at += 2;
            value.push(u16::from_le_bytes(bytes));
        }
        Ok(value)
    }

    fn object_key(&mut self) -> Result<ObjectKey, WireError> {
        let value = self.string()?;
        if let Some(existing) = self.object_keys.get(value.as_slice()) {
            return Ok(existing.clone());
        }
        let value = Rc::<[u16]>::from(value);
        self.object_keys.insert(value.clone());
        Ok(value)
    }

    fn collection_context(context: WireContext, key: &[u16]) -> WireContext {
        if matches!(context, WireContext::Root) && utf16_eq(key, "input") {
            return WireContext::Dataset;
        }
        if matches!(context, WireContext::Root | WireContext::Dataset) {
            for name in [
                "assemblies",
                "sequences",
                "annotationSets",
                "features",
                "anchorPairs",
                "observations",
                "blocks",
                "memberships",
                "sources",
                "sourceGroups",
                "sourceMappings",
                "scoreDefinitions",
            ] {
                if utf16_eq(key, name) {
                    return WireContext::Collection(name);
                }
            }
        }
        WireContext::Other
    }

    fn check_collection(&mut self, context: WireContext, length: usize) -> Result<(), WireError> {
        let WireContext::Collection(name) = context else {
            return Ok(());
        };
        if length > COLLECTION_ROW_LIMIT {
            return Err(WireError::resource(
                "Canonical collection/total record limit exceeded.",
            ));
        }
        self.records = self.records.checked_add(length as u64).ok_or_else(|| {
            WireError::resource("Canonical collection/total record limit exceeded.")
        })?;
        if self.records > TOTAL_RECORD_LIMIT {
            return Err(WireError::resource(
                "Canonical collection/total record limit exceeded.",
            ));
        }
        if name == "features" && length > FEATURE_LIMIT {
            return Err(WireError::resource(
                "Qualification dataset/revision exceeds 200000 total canonical features.",
            ));
        }
        Ok(())
    }

    fn node(&mut self) -> Result<Node, WireError> {
        self.node_at(0, WireContext::Root)
    }

    fn node_at(&mut self, depth: usize, context: WireContext) -> Result<Node, WireError> {
        if depth > DEPTH_LIMIT {
            return Err(WireError::resource(
                "Input exceeds the explicit node/depth limit.",
            ));
        }
        self.nodes += 1;
        if self.nodes > NODE_LIMIT {
            return Err(WireError::resource(
                "Input exceeds the explicit node/depth limit.",
            ));
        }
        self.account(1)?;
        match self.u8()? {
            0 => Ok(Node::Null),
            1 => Ok(Node::Bool(false)),
            2 => Ok(Node::Bool(true)),
            3 => {
                self.account(8)?;
                let value = self.f64()?;
                if !value.is_finite() {
                    return Err(WireError::invalid("JSON numbers must be finite."));
                }
                Ok(Node::Number(value))
            }
            4 => Ok(Node::String(self.string()?)),
            5 => {
                let length = self.u32()?;
                if length > ORDINAL_LIMIT {
                    return Err(WireError::resource("Array exceeds ordinal limit."));
                }
                self.require_minimum(length, 1)?;
                self.check_collection(context, length)?;
                self.account(4)?;
                let reference = self.references.len();
                if reference > ORDINAL_LIMIT {
                    return Err(WireError::resource("Wire reference limit exceeded."));
                }
                self.references.push(None);
                let mut values = Vec::new();
                Self::reserve(&mut values, length)?;
                for _ in 0..length {
                    values.push(self.node_at(depth + 1, WireContext::Other)?);
                }
                let node = array(values);
                self.references[reference] = Some(node.clone());
                Ok(node)
            }
            6 => {
                let length = self.u32()?;
                if length > ORDINAL_LIMIT {
                    return Err(WireError::resource("Object exceeds ordinal limit."));
                }
                self.require_minimum(length, 5)?;
                self.account(4)?;
                let reference = self.references.len();
                if reference > ORDINAL_LIMIT {
                    return Err(WireError::resource("Wire reference limit exceeded."));
                }
                self.references.push(None);
                let mut values = Vec::new();
                Self::reserve(&mut values, length)?;
                let mut keys = HashSet::new();
                for _ in 0..length {
                    let key = self.object_key()?;
                    if !keys.insert(key.clone()) {
                        return Err(WireError::invalid("Wire object contains a duplicate key."));
                    }
                    let child_context = Self::collection_context(context, key.as_ref());
                    values.push((key, self.node_at(depth + 1, child_context)?));
                }
                let node = object_units(values);
                self.references[reference] = Some(node.clone());
                Ok(node)
            }
            7 => {
                let reference = self.u32()?;
                let node = self
                    .references
                    .get(reference)
                    .and_then(Option::as_ref)
                    .cloned()
                    .ok_or_else(|| WireError::invalid("Invalid wire reference."))?;
                if let Node::Array(values) = &node {
                    self.check_collection(context, values.len())?;
                }
                Ok(node)
            }
            _ => Err(WireError::invalid("Unknown wire tag.")),
        }
    }
}

#[derive(Clone)]
struct Record {
    collection: ObjectKey,
    index: usize,
    id: Option<Vec<u16>>,
}

#[derive(Clone)]
struct Diagnostic {
    code: String,
    severity: &'static str,
    path: Vec<Node>,
    record: Option<Record>,
    message: String,
}

fn path(parts: &[PathPart<'_>]) -> Vec<Node> {
    parts
        .iter()
        .map(|part| match part {
            PathPart::Key(value) => string(value),
            PathPart::Index(value) => number(*value),
        })
        .collect()
}

enum PathPart<'a> {
    Key(&'a str),
    Index(usize),
}

fn diagnostic(code: &str, path: Vec<Node>, message: &str, data: Option<&Node>) -> Diagnostic {
    let record = match (path.first(), path.get(1)) {
        (Some(Node::String(collection)), Some(Node::Number(index)))
            if index.is_finite() && *index >= 0.0 && index.fract() == 0.0 =>
        {
            let index = *index as usize;
            let id = data
                .and_then(|root| root.get_units(collection.as_ref()))
                .and_then(Node::array)
                .and_then(|rows| rows.get(index))
                .and_then(|row| row.get("id"))
                .and_then(Node::string)
                .map(<[u16]>::to_vec);
            Some(Record {
                collection: Rc::from(collection.clone()),
                index,
                id,
            })
        }
        _ => None,
    };
    Diagnostic {
        code: code.into(),
        severity: "error",
        path,
        record,
        message: message.into(),
    }
}

fn bounded(mut diagnostics: Vec<Diagnostic>) -> Vec<Diagnostic> {
    if diagnostics.len() <= DIAGNOSTIC_LIMIT {
        return diagnostics;
    }
    diagnostics.truncate(DIAGNOSTIC_LIMIT - 1);
    diagnostics.push(diagnostic(
        "resource-limit",
        vec![],
        "Diagnostic count exceeds the explicit limit.",
        None,
    ));
    diagnostics
}

fn diagnostic_node(diagnostic: &Diagnostic) -> Node {
    let mut entries = vec![
        ("code", string(&diagnostic.code)),
        ("severity", string(diagnostic.severity)),
        ("path", array(diagnostic.path.clone())),
    ];
    if let Some(record) = &diagnostic.record {
        let mut record_entries = vec![
            (
                "collection",
                Node::String(record.collection.as_ref().to_vec()),
            ),
            ("index", number(record.index)),
        ];
        if let Some(id) = &record.id {
            record_entries.push(("id", Node::String(id.clone())));
        }
        entries.push(("record", object(record_entries)));
    }
    entries.push(("message", string(&diagnostic.message)));
    object(entries)
}

fn success_node(value: Node) -> Node {
    object(vec![
        ("ok", Node::Bool(true)),
        ("value", value),
        ("diagnostics", array(vec![])),
    ])
}

fn failure_node(diagnostics: Vec<Diagnostic>) -> Node {
    object(vec![
        ("ok", Node::Bool(false)),
        (
            "diagnostics",
            array(bounded(diagnostics).iter().map(diagnostic_node).collect()),
        ),
    ])
}

fn encode_success(value: Node) -> Vec<u8> {
    encode_wire(&success_node(value))
}

fn encode_failure(diagnostics: Vec<Diagnostic>) -> Vec<u8> {
    encode_wire(&failure_node(diagnostics))
}

#[derive(Default)]
struct Store {
    datasets: HandleTable<Rc<PreparedState>>,
    selections: HandleTable<SelectionState>,
}

#[derive(Clone)]
enum StagedInput {
    Ready(Node),
    Rejected(WireError),
}

enum PendingEffect {
    CreatedPrepared(u32),
    CreatedSelection(u32),
    DisposePrepared {
        handle: u32,
        value: Rc<PreparedState>,
    },
    DisposeSelection {
        handle: u32,
        value: SelectionState,
    },
}

struct StagedRequest {
    input: StagedInput,
    executed: bool,
    pending_effect: Option<PendingEffect>,
}

struct StagedSlot {
    generation: u32,
    retired: bool,
    value: Option<StagedRequest>,
}

impl Default for StagedSlot {
    fn default() -> Self {
        Self {
            generation: 1,
            retired: false,
            value: None,
        }
    }
}

impl StagedSlot {
    fn insert(&mut self, value: StagedInput) -> Option<u32> {
        if self.retired || self.value.is_some() {
            return None;
        }
        self.value = Some(StagedRequest {
            input: value,
            executed: false,
            pending_effect: None,
        });
        Some(self.generation)
    }

    fn begin_execute(&mut self, handle: u32) -> Result<StagedInput, &'static str> {
        if handle != self.generation {
            return Err("Staged request is unknown or released.");
        }
        let request = self
            .value
            .as_mut()
            .ok_or("Staged request is unknown or released.")?;
        if request.executed {
            return Err("Staged request was already executed.");
        }
        request.executed = true;
        Ok(request.input.clone())
    }

    fn set_pending_effect(&mut self, handle: u32, effect: PendingEffect) -> bool {
        if handle != self.generation {
            return false;
        }
        let Some(request) = self.value.as_mut() else {
            return false;
        };
        if !request.executed || request.pending_effect.is_some() {
            return false;
        }
        request.pending_effect = Some(effect);
        true
    }

    fn commit(&mut self, handle: u32) -> bool {
        if handle != self.generation || !self.value.as_ref().is_some_and(|request| request.executed)
        {
            return false;
        }
        self.remove(handle).is_some()
    }

    fn remove(&mut self, handle: u32) -> Option<StagedRequest> {
        if handle != self.generation {
            return None;
        }
        let value = self.value.take()?;
        if self.generation == u32::MAX {
            self.retired = true;
        } else {
            self.generation += 1;
        }
        Some(value)
    }
}

const RESPONSE_ALLOCATION_LIMIT: usize = 16;

struct ResponseAllocation {
    staged_handle: u32,
    bytes: Box<[u8]>,
}

struct ResponseAllocations {
    slots: Vec<Option<ResponseAllocation>>,
    next: usize,
}

impl Default for ResponseAllocations {
    fn default() -> Self {
        Self {
            slots: (0..RESPONSE_ALLOCATION_LIMIT).map(|_| None).collect(),
            next: 0,
        }
    }
}

impl ResponseAllocations {
    fn insert(&mut self, staged_handle: u32, bytes: Vec<u8>) -> Option<(usize, usize)> {
        let offset = (0..self.slots.len())
            .find(|offset| self.slots[(self.next + offset) % self.slots.len()].is_none())?;
        let index = (self.next + offset) % self.slots.len();
        self.next = (index + 1) % self.slots.len();
        let bytes = bytes.into_boxed_slice();
        let pointer = bytes.as_ptr() as usize;
        let length = bytes.len();
        if length > u32::MAX as usize {
            return None;
        }
        self.slots[index] = Some(ResponseAllocation {
            staged_handle,
            bytes,
        });
        Some((pointer, length))
    }

    fn release(&mut self, pointer: *const u8, length: usize) -> bool {
        let Some(slot) = self.slots.iter_mut().find(|slot| {
            slot.as_ref().is_some_and(|allocation| {
                std::ptr::eq(allocation.bytes.as_ptr(), pointer) && allocation.bytes.len() == length
            })
        }) else {
            return false;
        };
        slot.take();
        true
    }

    fn has_for_stage(&self, staged_handle: u32) -> bool {
        self.slots
            .iter()
            .flatten()
            .any(|allocation| allocation.staged_handle == staged_handle)
    }

    fn release_for_stage(&mut self, staged_handle: u32) {
        for slot in &mut self.slots {
            if slot
                .as_ref()
                .is_some_and(|allocation| allocation.staged_handle == staged_handle)
            {
                slot.take();
            }
        }
    }
}

const HANDLE_SLOT_BITS: u32 = 16;
const HANDLE_SLOT_MASK: u32 = (1 << HANDLE_SLOT_BITS) - 1;
const HANDLE_GENERATION_MAX: u16 = u16::MAX;

struct HandleSlot<T> {
    generation: u16,
    value: Option<T>,
    retired: bool,
}

struct HandleTable<T> {
    slots: Vec<HandleSlot<T>>,
    free: Vec<u16>,
}

impl<T> Default for HandleTable<T> {
    fn default() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
        }
    }
}

impl<T> HandleTable<T> {
    fn insert(&mut self, value: T) -> Option<u32> {
        let index = if let Some(index) = self.free.pop() {
            index as usize
        } else {
            if self.slots.len() > HANDLE_SLOT_MASK as usize {
                return None;
            }
            self.slots.push(HandleSlot {
                generation: 1,
                value: None,
                retired: false,
            });
            self.slots.len() - 1
        };
        let slot = &mut self.slots[index];
        debug_assert!(!slot.retired);
        slot.value = Some(value);
        Some((u32::from(slot.generation) << HANDLE_SLOT_BITS) | index as u32)
    }

    fn get(&self, handle: u32) -> Option<&T> {
        let index = (handle & HANDLE_SLOT_MASK) as usize;
        let generation = (handle >> HANDLE_SLOT_BITS) as u16;
        let slot = self.slots.get(index)?;
        (slot.generation == generation)
            .then_some(slot.value.as_ref())
            .flatten()
    }

    fn remove(&mut self, handle: u32) -> Option<T> {
        let index = (handle & HANDLE_SLOT_MASK) as usize;
        let generation = (handle >> HANDLE_SLOT_BITS) as u16;
        let slot = self.slots.get_mut(index)?;
        if slot.generation != generation {
            return None;
        }
        let value = slot.value.take()?;
        if slot.generation == HANDLE_GENERATION_MAX {
            slot.retired = true;
        } else {
            slot.generation += 1;
            self.free.push(index as u16);
        }
        Some(value)
    }

    fn restore(&mut self, handle: u32, value: T) -> bool {
        let index = (handle & HANDLE_SLOT_MASK) as usize;
        let generation = (handle >> HANDLE_SLOT_BITS) as u16;
        let Some(slot) = self.slots.get_mut(index) else {
            return false;
        };
        if slot.value.is_some() {
            return false;
        }
        if slot.retired {
            if generation != HANDLE_GENERATION_MAX {
                return false;
            }
            slot.retired = false;
        } else {
            if generation == HANDLE_GENERATION_MAX || slot.generation != generation + 1 {
                return false;
            }
            let Some(position) = self
                .free
                .iter()
                .position(|candidate| *candidate as usize == index)
            else {
                return false;
            };
            self.free.swap_remove(position);
        }
        slot.generation = generation;
        slot.value = Some(value);
        true
    }

    fn len(&self) -> usize {
        self.slots
            .iter()
            .filter(|slot| slot.value.is_some())
            .count()
    }

    fn values(&self) -> impl Iterator<Item = &T> {
        self.slots.iter().filter_map(|slot| slot.value.as_ref())
    }
}

fn record_pending_effect(staged_handle: Option<u32>, effect: PendingEffect) -> bool {
    match staged_handle {
        Some(staged_handle) => {
            STAGED_INPUT.with(|input| input.borrow_mut().set_pending_effect(staged_handle, effect))
        }
        None => true,
    }
}

fn rollback_effect(effect: PendingEffect) {
    STORE.with(|store| {
        let mut store = store.borrow_mut();
        match effect {
            PendingEffect::CreatedPrepared(handle) => {
                store.datasets.remove(handle);
            }
            PendingEffect::CreatedSelection(handle) => {
                store.selections.remove(handle);
            }
            PendingEffect::DisposePrepared { handle, value } => {
                let restored = store.datasets.restore(handle, value);
                debug_assert!(restored);
            }
            PendingEffect::DisposeSelection { handle, value } => {
                let restored = store.selections.restore(handle, value);
                debug_assert!(restored);
            }
        }
    });
}

type RegionOrdinals = (Node, Vec<u32>, Vec<u32>, Vec<u32>, Vec<u32>);
type BlockOrdinals = (u32, Vec<u32>, Vec<u32>, Vec<u32>);
type TrackState = HashMap<&'static str, HashMap<Vec<u16>, (f64, f64, f64, Node)>>;

#[derive(Clone, Default)]
struct Coordinates {
    feature_start: Vec<f64>,
    feature_end: Vec<f64>,
    query_start: Vec<f64>,
    query_end: Vec<f64>,
    subject_start: Vec<f64>,
    subject_end: Vec<f64>,
}

impl Coordinates {
    fn length(&self) -> usize {
        self.feature_start.len()
            + self.feature_end.len()
            + self.query_start.len()
            + self.query_end.len()
            + self.subject_start.len()
            + self.subject_end.len()
    }
}

#[derive(Clone, Default)]
struct IntervalIndex {
    ordinals: Vec<u32>,
    max_end: Vec<f64>,
}

impl IntervalIndex {
    fn length(&self) -> usize {
        self.ordinals.len() + self.max_end.len()
    }
}

#[derive(Clone, Default)]
struct Adjacency {
    offsets: Vec<u32>,
    ordinals: Vec<u32>,
}

impl Adjacency {
    fn row(&self, row: usize) -> impl Iterator<Item = usize> + '_ {
        let start = self.offsets[row] as usize;
        let end = self.offsets[row + 1] as usize;
        self.ordinals[start..end]
            .iter()
            .map(|value| *value as usize)
    }

    fn length(&self) -> usize {
        self.offsets.len() + self.ordinals.len()
    }
}

#[derive(Clone)]
struct PreparedState {
    data: Rc<Node>,
    canonical_wire_bytes: usize,
    canonical_owned_bytes: usize,
    lookup_index_key_bytes: usize,
    lookup_index_map_bytes: usize,
    canonical_graph_stats: CanonicalGraphStats,
    feature_index: Rc<ProfiledHashMap<Vec<u16>, usize, RandomState>>,
    block_index: Rc<ProfiledHashMap<Vec<u16>, usize, RandomState>>,
    coordinates: Rc<Coordinates>,
    intervals: Rc<HashMap<&'static str, HashMap<Vec<u16>, IntervalIndex>>>,
    pair_query_typed: Rc<Vec<u32>>,
    pair_subject_typed: Rc<Vec<u32>>,
    observation_pairs: Rc<Vec<u32>>,
    membership_pairs: Rc<Vec<u32>>,
    pair_adjacency: Rc<Adjacency>,
    pair_observation_adjacency: Rc<Adjacency>,
    block_membership_adjacency: Rc<Adjacency>,
    membership_observation_adjacency: Rc<Adjacency>,
}

#[derive(Clone)]
enum SelectionState {
    Region {
        state: Rc<PreparedState>,
        request: Node,
        query: Vec<u32>,
        subject: Vec<u32>,
        pairs: Vec<u32>,
        observations: Vec<u32>,
    },
    Block {
        state: Rc<PreparedState>,
        block: u32,
        memberships: Vec<u32>,
        pairs: Vec<u32>,
        observations: Vec<u32>,
    },
}

thread_local! {
    static STORE: RefCell<Store> = RefCell::new(Store::default());
    static STAGED_INPUT: RefCell<StagedSlot> = RefCell::new(StagedSlot::default());
    static RESPONSE_ALLOCATIONS: RefCell<ResponseAllocations> = RefCell::new(ResponseAllocations::default());
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut bytes = vec![0_u8; length];
    let pointer = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    pointer
}

#[unsafe(no_mangle)]
/// Returns and clears the byte size of the latest failed Rust allocation attempt.
/// A zero result means no allocation failure has been observed since the previous call.
pub extern "C" fn take_allocation_failure_bytes() -> u64 {
    ALLOCATOR_LAST_FAILURE_BYTES.swap(0, AtomicOrdering::Relaxed)
}

#[unsafe(no_mangle)]
/// Releases a byte allocation previously returned by [`alloc`].
///
/// # Safety
/// `pointer` and `length` must identify exactly one live allocation created by this module,
/// and that allocation must not have been released already.
pub unsafe extern "C" fn dealloc(pointer: *mut u8, length: usize) {
    if !pointer.is_null() {
        unsafe {
            drop(Vec::from_raw_parts(pointer, length, length));
        }
    }
}

fn pack(staged_handle: u32, bytes: Vec<u8>) -> u64 {
    let allocation = RESPONSE_ALLOCATIONS
        .with(|allocations| allocations.borrow_mut().insert(staged_handle, bytes));
    let Some((pointer, length)) = allocation else {
        return 0;
    };
    let Ok(wasm_pointer) = u32::try_from(pointer) else {
        RESPONSE_ALLOCATIONS.with(|allocations| {
            allocations
                .borrow_mut()
                .release(pointer as *const u8, length);
        });
        return 0;
    };
    (u64::from(wasm_pointer) << 32) | length as u64
}

#[unsafe(no_mangle)]
/// Releases exactly one live packed response allocation.
/// Returns one only when `pointer` and `length` match the original allocation exactly.
pub extern "C" fn release_response(pointer: *const u8, length: usize) -> u32 {
    u32::from(
        RESPONSE_ALLOCATIONS.with(|allocations| allocations.borrow_mut().release(pointer, length)),
    )
}

#[unsafe(no_mangle)]
/// Commits one executed staged request after its response was decoded and released.
/// Returns one only when no live response allocation remains for the request.
pub extern "C" fn commit_staged(staged_handle: u32) -> u32 {
    if RESPONSE_ALLOCATIONS.with(|allocations| allocations.borrow().has_for_stage(staged_handle)) {
        return 0;
    }
    STAGED_INPUT.with(|input| u32::from(input.borrow_mut().commit(staged_handle)))
}

fn wire_error(code: &str, message: &str) -> Vec<u8> {
    encode_failure(vec![diagnostic(code, vec![], message, None)])
}

#[unsafe(no_mangle)]
/// Decodes a caller-owned wire request into a staged Rust value.
///
/// # Safety
/// `pointer..pointer + length` must remain readable for this call. The allocation remains
/// caller-owned regardless of success or trap, so the caller may release it after this call
/// returns or traps. A nonzero return is an opaque staged-request handle.
pub unsafe extern "C" fn stage(pointer: *const u8, length: usize) -> u32 {
    let staged = if pointer.is_null() && length != 0 {
        StagedInput::Rejected(WireError::invalid("Wire allocation pointer is null."))
    } else if length > WASM32_WIRE_BYTE_LIMIT {
        StagedInput::Rejected(WireError::resource(
            "Lossless wire exceeds Wasm32 transfer capacity.",
        ))
    } else {
        let bytes = if pointer.is_null() {
            &[]
        } else {
            unsafe { std::slice::from_raw_parts(pointer, length) }
        };
        match decode_bytes(bytes) {
            Ok(input) => StagedInput::Ready(input),
            Err(error) => StagedInput::Rejected(error),
        }
    };
    STAGED_INPUT.with(|input| input.borrow_mut().insert(staged).unwrap_or(0))
}

#[unsafe(no_mangle)]
/// Executes an operation over a staged request without consuming the staged handle.
/// The caller must invoke [`discard_staged`] after every normal return or trap.
pub extern "C" fn execute(operation: u32, staged_handle: u32) -> u64 {
    let staged = STAGED_INPUT.with(|input| input.borrow_mut().begin_execute(staged_handle));
    let response = match staged {
        Ok(StagedInput::Ready(input)) => process_input(operation, input, Some(staged_handle)),
        Ok(StagedInput::Rejected(error)) => wire_error(error.code, &error.message),
        Err(message) => wire_error("invalid-shape", message),
    };
    pack(staged_handle, response)
}

#[unsafe(no_mangle)]
/// Releases one staged request. Returns one when a live handle was released and zero otherwise.
pub extern "C" fn discard_staged(staged_handle: u32) -> u32 {
    let request = STAGED_INPUT.with(|input| input.borrow_mut().remove(staged_handle));
    let Some(request) = request else {
        return 0;
    };
    if let Some(effect) = request.pending_effect {
        rollback_effect(effect);
    }
    RESPONSE_ALLOCATIONS
        .with(|allocations| allocations.borrow_mut().release_for_stage(staged_handle));
    1
}

/// Executes the same lossless core wire protocol without the Wasm pointer ABI.
/// The native release runner uses this boundary so native and Wasm share all core logic.
pub fn process_bytes(operation: u32, bytes: &[u8]) -> Vec<u8> {
    if bytes.len() > WASM32_WIRE_BYTE_LIMIT {
        return wire_error(
            "resource-limit",
            "Lossless wire exceeds Wasm32 transfer capacity.",
        );
    }
    match decode_bytes(bytes) {
        Ok(input) => process_input(operation, input, None),
        Err(error) => wire_error(error.code, &error.message),
    }
}

fn decode_bytes(bytes: &[u8]) -> Result<Node, WireError> {
    let mut reader = Reader {
        bytes,
        at: 0,
        references: Vec::new(),
        object_keys: HashSet::new(),
        nodes: 0,
        string_code_units: 0,
        accounted_bytes: 0,
        records: 0,
    };
    match reader.node() {
        Ok(input) if reader.at == bytes.len() => Ok(input),
        Ok(_) => Err(WireError::invalid("Wire has trailing bytes.")),
        Err(error) => Err(error),
    }
}

fn process_input(operation: u32, input: Node, staged_handle: Option<u32>) -> Vec<u8> {
    match operation {
        0 => validate_response(&input),
        1 => prepare_response(input, staged_handle),
        2 => export_response(&input),
        3 => dispose_response(&input, staged_handle),
        4 => prepared_argument_response(&input, lookup_feature),
        5 => prepared_argument_response(&input, summarize),
        6 => prepared_argument_response(&input, select_regions),
        7 => prepared_argument_response(&input, count_regions),
        8 => prepared_argument_response(&input, select_block),
        9 => prepared_selection_response(&input, staged_handle, acquire_region_selection),
        10 => prepared_selection_response(&input, staged_handle, acquire_block_selection),
        11 => selection_response(&input, selection_counts),
        12 => selection_response(&input, materialize_region_selection),
        13 => selection_response(&input, materialize_block_selection),
        14 => dispose_selection_response(&input, staged_handle),
        15 => selection_response(&input, inspect_region_selection),
        16 => prepared_argument_response(&input, build_detail_table),
        17 => prepared_argument_response(&input, layout_parallel),
        18 => prepared_argument_response(&input, allocation_inventory),
        19 => memory_stats_response(),
        _ => wire_error("invalid-shape", "Unknown operation."),
    }
}

fn validate_response(input: &Node) -> Vec<u8> {
    let diagnostics = validate(input);
    if diagnostics.is_empty() {
        encode_node_response(input)
    } else {
        encode_failure(diagnostics)
    }
}

fn prepare_response(input: Node, staged_handle: Option<u32>) -> Vec<u8> {
    let (input, options) =
        if let (Some(data), Some(options)) = (input.get("input"), input.get("options")) {
            (data.clone(), options.clone())
        } else {
            (input, object_units(vec![]))
        };
    let option_diagnostics = validate_prepare_options(&options);
    if !option_diagnostics.is_empty() {
        return encode_failure(option_diagnostics);
    }
    let semantic_indexes = match validate_for_preparation(&input) {
        Ok(indexes) => indexes,
        Err(diagnostics) => return encode_failure(diagnostics),
    };
    let dataset_id = input.get("datasetId").unwrap().clone();
    let revision = input.get("revision").unwrap().clone();
    let fingerprint = match fingerprint(&input) {
        Ok(value) => value,
        Err(error) => return encode_failure(vec![error]),
    };
    let prepared = build_prepared(input, semantic_indexes);
    let handle = STORE.with(|store| store.borrow_mut().datasets.insert(Rc::new(prepared)));
    let Some(handle) = handle else {
        return encode_failure(vec![diagnostic(
            "resource-limit",
            vec![],
            "Prepared handle capacity is exhausted.",
            None,
        )]);
    };
    if !record_pending_effect(staged_handle, PendingEffect::CreatedPrepared(handle)) {
        STORE.with(|store| {
            store.borrow_mut().datasets.remove(handle);
        });
        return wire_error(
            "resource-limit",
            "Prepared handle could not be bound to the staged request.",
        );
    }
    encode_success(object(vec![
        ("handle", Node::Number(handle as f64)),
        ("datasetId", dataset_id),
        ("revision", revision),
        ("fingerprint", string(&fingerprint)),
    ]))
}

fn validate_prepare_options(options: &Node) -> Vec<Diagnostic> {
    let mut errors = validate_named_shape(options, "PrepareOptionsData");
    if !errors.is_empty() {
        return errors;
    }
    if options
        .get("ownership")
        .and_then(Node::string)
        .is_some_and(|value| utf16_eq(value, "compact"))
        && options.get("detail").is_some()
    {
        return vec![diagnostic(
            "invalid-options",
            vec![],
            "Nine-cell attribution retains rows; compact ownership is a separate comparison.",
            None,
        )];
    }
    let selected_options = [("construction", "dense"), ("ownership", "rows")];
    for (name, expected) in selected_options {
        if let Some(value) = options.get(name).and_then(Node::string)
            && !utf16_eq(value, expected)
        {
            errors.push(diagnostic(
                "invalid-options",
                path(&[PathPart::Key(name)]),
                "Rust/Wasm implements only the selected TS-row-optimized configuration.",
                None,
            ));
        }
    }
    if let Some(stores) = options.get("stores").and_then(Node::object) {
        for name in ["coordinates", "indexes", "adjacency", "selections"] {
            if let Some(value) = stores
                .iter()
                .find_map(|(candidate, value)| utf16_eq(candidate, name).then_some(value))
                .and_then(Node::string)
                && !utf16_eq(value, "typed")
            {
                errors.push(diagnostic(
                    "invalid-options",
                    path(&[PathPart::Key("stores"), PathPart::Key(name)]),
                    "Rust/Wasm implements only the selected TS-row-optimized configuration.",
                    None,
                ));
            }
        }
    }
    if options.get("detail").is_some() {
        errors.push(diagnostic(
            "invalid-options",
            path(&[PathPart::Key("detail")]),
            "Rust/Wasm does not expose Stage 1 attribution-only detail variants.",
            None,
        ));
    }
    errors
}

fn handle(input: &Node) -> Option<u32> {
    input.number().and_then(|value| {
        (value.is_finite() && value.fract() == 0.0 && value >= 0.0 && value <= u32::MAX as f64)
            .then_some(value as u32)
    })
}

fn invalid_prepared() -> Vec<u8> {
    encode_failure(vec![diagnostic(
        "invalid-prepared",
        vec![],
        "Handle is not a live prepared dataset.",
        None,
    )])
}

fn export_response(input: &Node) -> Vec<u8> {
    let Some(handle) = handle(input) else {
        return invalid_prepared();
    };
    STORE.with(|store| match store.borrow().datasets.get(handle) {
        Some(state) => encode_node_response(&state.data),
        None => invalid_prepared(),
    })
}

fn dispose_response(input: &Node, staged_handle: Option<u32>) -> Vec<u8> {
    let Some(handle) = handle(input) else {
        return invalid_prepared();
    };
    let removed = STORE.with(|store| store.borrow_mut().datasets.remove(handle));
    if let Some(value) = removed {
        let fallback = Rc::clone(&value);
        if !record_pending_effect(
            staged_handle,
            PendingEffect::DisposePrepared { handle, value },
        ) {
            let restored =
                STORE.with(|store| store.borrow_mut().datasets.restore(handle, fallback));
            debug_assert!(restored);
            return wire_error(
                "resource-limit",
                "Prepared disposal could not be bound to the staged request.",
            );
        }
    }
    encode_success(Node::Null)
}

fn prepared_argument_response(
    input: &Node,
    operation: fn(&PreparedState, &Node) -> Result<Node, Vec<Diagnostic>>,
) -> Vec<u8> {
    let Some(handle) = input.get("handle").and_then(handle) else {
        return invalid_prepared();
    };
    let argument = input.get("argument").unwrap_or(&Node::Null);
    STORE.with(|store| {
        let state = {
            let store = store.borrow();
            store.datasets.get(handle).cloned()
        };
        let Some(state) = state else {
            return invalid_prepared();
        };
        match operation(&state, argument) {
            Ok(value) => encode_node_response(&value),
            Err(diagnostics) => encode_failure(diagnostics),
        }
    })
}

type PreparedSelectionOperation =
    fn(Rc<PreparedState>, &Node) -> Result<(Node, u32), Vec<Diagnostic>>;

fn prepared_selection_response(
    input: &Node,
    staged_handle: Option<u32>,
    operation: PreparedSelectionOperation,
) -> Vec<u8> {
    let Some(handle) = input.get("handle").and_then(handle) else {
        return invalid_prepared();
    };
    let argument = input.get("argument").unwrap_or(&Node::Null);
    STORE.with(|store| {
        let state = {
            let store = store.borrow();
            store.datasets.get(handle).cloned()
        };
        let Some(state) = state else {
            return invalid_prepared();
        };
        match operation(state, argument) {
            Ok((value, selection_handle)) => {
                if record_pending_effect(
                    staged_handle,
                    PendingEffect::CreatedSelection(selection_handle),
                ) {
                    encode_node_response(&value)
                } else {
                    store.borrow_mut().selections.remove(selection_handle);
                    wire_error(
                        "resource-limit",
                        "Selection handle could not be bound to the staged request.",
                    )
                }
            }
            Err(diagnostics) => encode_failure(diagnostics),
        }
    })
}

fn selection_response(
    input: &Node,
    operation: fn(&SelectionState) -> Result<Node, Vec<Diagnostic>>,
) -> Vec<u8> {
    let Some(handle) = handle(input) else {
        return invalid_selection();
    };
    STORE.with(|store| {
        let store = store.borrow();
        let Some(selection) = store.selections.get(handle) else {
            return invalid_selection();
        };
        match operation(selection) {
            Ok(value) => encode_node_response(&value),
            Err(diagnostics) => encode_failure(diagnostics),
        }
    })
}

fn invalid_selection() -> Vec<u8> {
    encode_failure(vec![diagnostic(
        "invalid-selection",
        vec![],
        "Selection is unknown or disposed.",
        None,
    )])
}

fn dispose_selection_response(input: &Node, staged_handle: Option<u32>) -> Vec<u8> {
    let Some(handle) = handle(input) else {
        return invalid_selection();
    };
    let removed = STORE.with(|store| store.borrow_mut().selections.remove(handle));
    if let Some(value) = removed {
        let fallback = value.clone();
        if !record_pending_effect(
            staged_handle,
            PendingEffect::DisposeSelection { handle, value },
        ) {
            let restored =
                STORE.with(|store| store.borrow_mut().selections.restore(handle, fallback));
            debug_assert!(restored);
            return wire_error(
                "resource-limit",
                "Selection disposal could not be bound to the staged request.",
            );
        }
    }
    encode_success(Node::Null)
}

fn build_prepared(data: Node, semantic_indexes: SemanticIndexes) -> PreparedState {
    let canonical_wire_bytes = encoded_wire_len(&data);
    let canonical_owned_bytes = canonical_owned_bytes(&data);
    let SemanticIndexes {
        feature_index,
        block_index,
        pair_index,
        observation_index,
    } = semantic_indexes;
    let lookup_index_key_bytes =
        hash_map_key_bytes(&feature_index) + hash_map_key_bytes(&block_index);
    let lookup_index_map_bytes = feature_index.allocation_size() + block_index.allocation_size();
    let coordinates = Coordinates {
        feature_start: rows(&data, "features")
            .iter()
            .map(|row| row.get("start").and_then(Node::number).unwrap())
            .collect(),
        feature_end: rows(&data, "features")
            .iter()
            .map(|row| row.get("end").and_then(Node::number).unwrap())
            .collect(),
        query_start: rows(&data, "blocks")
            .iter()
            .map(|row| {
                row.get("query")
                    .and_then(|region| region.get("start"))
                    .and_then(Node::number)
                    .unwrap()
            })
            .collect(),
        query_end: rows(&data, "blocks")
            .iter()
            .map(|row| {
                row.get("query")
                    .and_then(|region| region.get("end"))
                    .and_then(Node::number)
                    .unwrap()
            })
            .collect(),
        subject_start: rows(&data, "blocks")
            .iter()
            .map(|row| {
                row.get("subject")
                    .and_then(|region| region.get("start"))
                    .and_then(Node::number)
                    .unwrap()
            })
            .collect(),
        subject_end: rows(&data, "blocks")
            .iter()
            .map(|row| {
                row.get("subject")
                    .and_then(|region| region.get("end"))
                    .and_then(Node::number)
                    .unwrap()
            })
            .collect(),
    };
    let comparison = data.get("comparison").unwrap();
    let mut intervals = HashMap::new();
    for side in ["query", "subject"] {
        let role = comparison.get(side).unwrap();
        let annotation = text(role, "annotationSetId").unwrap();
        let mut interval_by_sequence = HashMap::new();
        for sequence in role.get("sequenceIds").unwrap().array().unwrap() {
            let sequence_id = sequence.string().unwrap().to_vec();
            let mut ordinals = rows(&data, "features")
                .iter()
                .enumerate()
                .filter_map(|(index, feature)| {
                    (text(feature, "annotationSetId") == Some(annotation)
                        && feature
                            .get("sequence")
                            .and_then(|value| text(value, "sequenceId"))
                            == Some(sequence_id.as_slice()))
                    .then_some(index)
                })
                .collect::<Vec<_>>();
            ordinals.sort_by(|left, right| {
                coordinates.feature_start[*left]
                    .total_cmp(&coordinates.feature_start[*right])
                    .then_with(|| {
                        coordinates.feature_end[*left].total_cmp(&coordinates.feature_end[*right])
                    })
                    .then_with(|| {
                        text(&rows(&data, "features")[*left], "id")
                            .unwrap()
                            .cmp(text(&rows(&data, "features")[*right], "id").unwrap())
                    })
            });
            let mut max = 0.0_f64;
            let max_end = ordinals
                .iter()
                .map(|ordinal| {
                    max = js_max(max, coordinates.feature_end[*ordinal]);
                    max
                })
                .collect();
            interval_by_sequence.insert(
                sequence_id.clone(),
                IntervalIndex {
                    ordinals: ordinals.iter().copied().map(ordinal).collect(),
                    max_end,
                },
            );
        }
        intervals.insert(side, interval_by_sequence);
    }
    let mut pair_query = Vec::new();
    let mut pair_subject = Vec::new();
    for pair in rows(&data, "anchorPairs") {
        pair_query.push(
            feature_index[&key(&[
                text(pair.get("query").unwrap(), "annotationSetId").unwrap(),
                text(pair.get("query").unwrap(), "featureId").unwrap(),
            ])],
        );
        pair_subject.push(
            feature_index[&key(&[
                text(pair.get("subject").unwrap(), "annotationSetId").unwrap(),
                text(pair.get("subject").unwrap(), "featureId").unwrap(),
            ])],
        );
    }
    let pair_query_typed = pair_query.iter().copied().map(ordinal).collect::<Vec<_>>();
    let pair_subject_typed = pair_subject
        .iter()
        .copied()
        .map(ordinal)
        .collect::<Vec<_>>();
    let mut feature_pairs = vec![Vec::new(); rows(&data, "features").len()];
    for (pair, feature) in pair_query.iter().copied().enumerate() {
        feature_pairs[feature].push(pair);
    }
    let mut pair_observations = vec![Vec::new(); rows(&data, "anchorPairs").len()];
    let mut observation_pairs = Vec::with_capacity(rows(&data, "observations").len());
    for (observation, row) in rows(&data, "observations").iter().enumerate() {
        let pair = pair_index[text(row, "pairId").unwrap()];
        pair_observations[pair].push(observation);
        observation_pairs.push(ordinal(pair));
    }
    let mut block_memberships = vec![Vec::new(); rows(&data, "blocks").len()];
    let mut membership_pairs = Vec::with_capacity(rows(&data, "memberships").len());
    let mut membership_observations = Vec::with_capacity(rows(&data, "memberships").len());
    for (membership, row) in rows(&data, "memberships").iter().enumerate() {
        block_memberships[block_index[text(row, "blockId").unwrap()]].push(membership);
        membership_pairs.push(ordinal(pair_index[text(row, "pairId").unwrap()]));
        membership_observations.push(
            row.get("observationIds")
                .and_then(Node::array)
                .unwrap_or(&[])
                .iter()
                .map(|id| observation_index[id.string().unwrap()])
                .collect::<Vec<_>>(),
        );
    }
    let pair_adjacency = adjacency_from_rows(&feature_pairs);
    let pair_observation_adjacency = adjacency_from_rows(&pair_observations);
    let block_membership_adjacency = adjacency_from_rows(&block_memberships);
    let membership_observation_adjacency = adjacency_from_rows(&membership_observations);
    let canonical_graph_stats = canonical_graph_stats(&data);
    PreparedState {
        data: Rc::new(data),
        canonical_wire_bytes,
        canonical_owned_bytes,
        lookup_index_key_bytes,
        lookup_index_map_bytes,
        canonical_graph_stats,
        feature_index: Rc::new(feature_index),
        block_index: Rc::new(block_index),
        coordinates: Rc::new(coordinates),
        intervals: Rc::new(intervals),
        pair_query_typed: Rc::new(pair_query_typed),
        pair_subject_typed: Rc::new(pair_subject_typed),
        observation_pairs: Rc::new(observation_pairs),
        membership_pairs: Rc::new(membership_pairs),
        pair_adjacency: Rc::new(pair_adjacency),
        pair_observation_adjacency: Rc::new(pair_observation_adjacency),
        block_membership_adjacency: Rc::new(block_membership_adjacency),
        membership_observation_adjacency: Rc::new(membership_observation_adjacency),
    }
}

fn compare_features(state: &Node, left: usize, right: usize) -> std::cmp::Ordering {
    let left = &rows(state, "features")[left];
    let right = &rows(state, "features")[right];
    left.get("start")
        .and_then(Node::number)
        .unwrap()
        .total_cmp(&right.get("start").and_then(Node::number).unwrap())
        .then_with(|| {
            left.get("end")
                .and_then(Node::number)
                .unwrap()
                .total_cmp(&right.get("end").and_then(Node::number).unwrap())
        })
        .then_with(|| text(left, "id").unwrap().cmp(text(right, "id").unwrap()))
}

fn property(name: &str, value: Node) -> (ObjectKey, Node) {
    (Rc::from(name.encode_utf16().collect::<Vec<_>>()), value)
}

fn schema_property<'a>(
    properties: &'a serde_json::Map<String, Value>,
    key: &[u16],
) -> Option<&'a Value> {
    properties
        .iter()
        .find_map(|(candidate, value)| utf16_eq(key, candidate).then_some(value))
}

fn object(entries: Vec<(&str, Node)>) -> Node {
    object_units(
        entries
            .into_iter()
            .map(|(key, value)| property(key, value))
            .collect(),
    )
}

fn object_units(entries: Vec<(ObjectKey, Node)>) -> Node {
    Node::Object(Rc::new(entries))
}

fn array(values: Vec<Node>) -> Node {
    Node::Array(Rc::new(values))
}

fn string(value: &str) -> Node {
    Node::String(value.encode_utf16().collect())
}

fn number(value: usize) -> Node {
    Node::Number(value as f64)
}

fn lookup_feature(state: &PreparedState, reference: &Node) -> Result<Node, Vec<Diagnostic>> {
    let diagnostics = validate_named_shape(reference, "FeatureRef");
    if !diagnostics.is_empty() {
        return Err(diagnostics);
    }
    let Some(annotation) = text(reference, "annotationSetId") else {
        return Err(vec![diagnostic(
            "invalid-shape",
            vec![],
            "Expected feature reference.",
            None,
        )]);
    };
    let Some(feature) = text(reference, "featureId") else {
        return Err(vec![diagnostic(
            "invalid-shape",
            vec![],
            "Expected feature reference.",
            None,
        )]);
    };
    let Some(ordinal) = state.feature_index.get(&key(&[annotation, feature])) else {
        return Err(vec![diagnostic(
            "unresolved-reference",
            vec![],
            "Feature does not exist.",
            None,
        )]);
    };
    Ok(rows(&state.data, "features")[*ordinal].clone())
}

fn summarize(state: &PreparedState, _argument: &Node) -> Result<Node, Vec<Diagnostic>> {
    let comparison = state.data.get("comparison").unwrap();
    let role = |side: &'static str| {
        let role = comparison.get(side).unwrap();
        array(
            role.get("sequenceIds")
                .unwrap()
                .array()
                .unwrap()
                .iter()
                .map(|sequence_id| {
                    let sequence_id = sequence_id.string().unwrap();
                    let sequence = rows(&state.data, "sequences")
                        .iter()
                        .find(|sequence| {
                            text(sequence, "assemblyId") == text(role, "assemblyId")
                                && text(sequence, "id") == Some(sequence_id)
                        })
                        .unwrap();
                    let ordinals = &state.intervals[side][sequence_id].ordinals;
                    let mut observed: Option<(f64, f64)> = None;
                    let mut data_extent: Option<(f64, f64)> = None;
                    for ordinal in ordinals {
                        let ordinal = *ordinal as usize;
                        extend_extent_values(
                            &mut observed,
                            state.coordinates.feature_start[ordinal],
                            state.coordinates.feature_end[ordinal],
                        );
                        extend_extent_values(
                            &mut data_extent,
                            state.coordinates.feature_start[ordinal],
                            state.coordinates.feature_end[ordinal],
                        );
                    }
                    for (block_ordinal, block) in rows(&state.data, "blocks").iter().enumerate() {
                        let region = block.get(side).unwrap();
                        if region
                            .get("sequence")
                            .and_then(|value| text(value, "assemblyId"))
                            == text(role, "assemblyId")
                            && region
                                .get("sequence")
                                .and_then(|value| text(value, "sequenceId"))
                                == Some(sequence_id)
                        {
                            let (start, end) = if side == "query" {
                                (
                                    state.coordinates.query_start[block_ordinal],
                                    state.coordinates.query_end[block_ordinal],
                                )
                            } else {
                                (
                                    state.coordinates.subject_start[block_ordinal],
                                    state.coordinates.subject_end[block_ordinal],
                                )
                            };
                            extend_extent_values(&mut data_extent, start, end);
                        }
                    }
                    let length = sequence.get("length").unwrap().clone();
                    let display = if !matches!(length, Node::Null) {
                        object(vec![("start", Node::Number(0.0)), ("end", length.clone())])
                    } else {
                        extent_node(data_extent)
                    };
                    object(vec![
                        (
                            "sequence",
                            object(vec![
                                (
                                    "assemblyId",
                                    Node::String(text(role, "assemblyId").unwrap().to_vec()),
                                ),
                                ("sequenceId", Node::String(sequence_id.to_vec())),
                            ]),
                        ),
                        ("length", length.clone()),
                        ("observedExtent", extent_node(observed)),
                        ("dataExtent", extent_node(data_extent)),
                        ("displayDomain", display),
                        (
                            "extentBasis",
                            string(if !matches!(length, Node::Null) {
                                "full-length"
                            } else if data_extent.is_some() {
                                "data-extent"
                            } else {
                                "unavailable"
                            }),
                        ),
                        ("featureCount", number(ordinals.len())),
                    ])
                })
                .collect(),
        )
    };
    let mut orientations = HashMap::from([("forward", 0), ("reverse", 0), ("unknown", 0)]);
    let mut coverages = HashMap::from([("complete", 0), ("partial", 0), ("unavailable", 0)]);
    for block in rows(&state.data, "blocks") {
        let orientation = text(block, "orientation").unwrap();
        let orientation = if utf16_eq(orientation, "forward") {
            "forward"
        } else if utf16_eq(orientation, "reverse") {
            "reverse"
        } else {
            "unknown"
        };
        *orientations.get_mut(orientation).unwrap() += 1;
        let coverage = text(block, "membershipCoverage").unwrap();
        let coverage = if utf16_eq(coverage, "complete") {
            "complete"
        } else if utf16_eq(coverage, "partial") {
            "partial"
        } else {
            "unavailable"
        };
        *coverages.get_mut(coverage).unwrap() += 1;
    }
    Ok(object(vec![
        ("datasetId", state.data.get("datasetId").unwrap().clone()),
        ("revision", state.data.get("revision").unwrap().clone()),
        (
            "counts",
            object(vec![
                ("features", number(rows(&state.data, "features").len())),
                ("pairs", number(rows(&state.data, "anchorPairs").len())),
                (
                    "observations",
                    number(rows(&state.data, "observations").len()),
                ),
                ("blocks", number(rows(&state.data, "blocks").len())),
                (
                    "memberships",
                    number(rows(&state.data, "memberships").len()),
                ),
            ]),
        ),
        (
            "orientationCounts",
            object(vec![
                ("forward", number(orientations["forward"])),
                ("reverse", number(orientations["reverse"])),
                ("unknown", number(orientations["unknown"])),
            ]),
        ),
        (
            "coverageCounts",
            object(vec![
                ("complete", number(coverages["complete"])),
                ("partial", number(coverages["partial"])),
                ("unavailable", number(coverages["unavailable"])),
            ]),
        ),
        ("query", role("query")),
        ("subject", role("subject")),
    ]))
}

fn extend_extent_values(extent: &mut Option<(f64, f64)>, start: f64, end: f64) {
    *extent = Some(match *extent {
        None => (start, end),
        Some((left, right)) => (js_min(left, start), js_max(right, end)),
    });
}

fn js_min(left: f64, right: f64) -> f64 {
    if left == 0.0 && right == 0.0 {
        if left.is_sign_negative() || right.is_sign_negative() {
            -0.0
        } else {
            0.0
        }
    } else {
        left.min(right)
    }
}

fn js_max(left: f64, right: f64) -> f64 {
    if left == 0.0 && right == 0.0 {
        if left.is_sign_positive() || right.is_sign_positive() {
            0.0
        } else {
            -0.0
        }
    } else {
        left.max(right)
    }
}

fn extent_node(extent: Option<(f64, f64)>) -> Node {
    extent.map_or(Node::Null, |(start, end)| {
        object(vec![
            ("start", Node::Number(start)),
            ("end", Node::Number(end)),
        ])
    })
}

fn validate_request(state: &PreparedState, request: &Node) -> Result<Node, Vec<Diagnostic>> {
    let diagnostics = validate_named_shape(request, "RegionRequestData");
    if !diagnostics.is_empty() {
        return Err(diagnostics);
    }
    let comparison = state.data.get("comparison").unwrap();
    for side in ["query", "subject"] {
        let Some(region) = request.get(side) else {
            return Err(vec![diagnostic(
                "invalid-shape",
                path(&[PathPart::Key(side)]),
                "Required field is absent.",
                None,
            )]);
        };
        let start = region
            .get("start")
            .and_then(Node::number)
            .unwrap_or(f64::NAN);
        let end = region.get("end").and_then(Node::number).unwrap_or(f64::NAN);
        if !start.is_finite()
            || !end.is_finite()
            || start < 0.0
            || end < 0.0
            || start > 9_007_199_254_740_991.0
            || end > 9_007_199_254_740_991.0
            || start.fract() != 0.0
            || end.fract() != 0.0
        {
            return Err(vec![diagnostic(
                "invalid-shape",
                path(&[PathPart::Key(side)]),
                "Region coordinates must be nonnegative safe integers.",
                None,
            )]);
        }
        if start >= end {
            return Err(vec![diagnostic(
                "invalid-interval",
                path(&[PathPart::Key(side), PathPart::Key("end")]),
                "Region requires positive length.",
                None,
            )]);
        }
        let role = comparison.get(side).unwrap();
        let sequence = region.get("sequence").unwrap();
        let sequence_id = text(sequence, "sequenceId").unwrap_or(&[]);
        let allowed = role
            .get("sequenceIds")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .any(|value| value.string() == Some(sequence_id));
        if text(sequence, "assemblyId") != text(role, "assemblyId") || !allowed {
            return Err(vec![diagnostic(
                "role-mismatch",
                path(&[PathPart::Key(side), PathPart::Key("sequence")]),
                "Region sequence is absent from the role.",
                None,
            )]);
        }
        let sequence_length = rows(&state.data, "sequences")
            .iter()
            .find(|candidate| {
                text(candidate, "assemblyId") == text(sequence, "assemblyId")
                    && text(candidate, "id") == Some(sequence_id)
            })
            .and_then(|candidate| candidate.get("length"))
            .and_then(Node::number);
        if sequence_length.is_some_and(|length| end > length) {
            return Err(vec![diagnostic(
                "out-of-bounds",
                path(&[PathPart::Key(side), PathPart::Key("end")]),
                "Region exceeds known length.",
                None,
            )]);
        }
    }
    let mut entries = request.object().unwrap().to_vec();
    if request.get("queryMode").is_none() {
        entries.push(property("queryMode", string("contained")));
    }
    if request.get("subjectMode").is_none() {
        entries.push(property("subjectMode", string("contained")));
    }
    Ok(object_units(entries))
}

fn selected_region(
    state: &PreparedState,
    request: &Node,
    order_observations: bool,
) -> Result<RegionOrdinals, Vec<Diagnostic>> {
    let request = validate_request(state, request)?;
    let select = |side: &'static str| {
        let region = request.get(side).unwrap();
        let sequence_id = text(region.get("sequence").unwrap(), "sequenceId").unwrap();
        let start = region.get("start").and_then(Node::number).unwrap();
        let end = region.get("end").and_then(Node::number).unwrap();
        let overlap = request
            .get(&format!("{side}Mode"))
            .and_then(Node::string)
            .is_some_and(|value| utf16_eq(value, "overlap"));
        let index = &state.intervals[side][sequence_id];
        let mut low = 0;
        let mut high = index.ordinals.len();
        while low < high {
            let middle = (low + high) / 2;
            let ordinal = index.ordinals[middle] as usize;
            if state.coordinates.feature_start[ordinal] < end {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        let mut hits = Vec::new();
        let mut cursor = low;
        while cursor > 0 {
            cursor -= 1;
            if index.max_end[cursor] <= start {
                break;
            }
            let feature_ordinal = index.ordinals[cursor] as usize;
            let feature_start = state.coordinates.feature_start[feature_ordinal];
            let feature_end = state.coordinates.feature_end[feature_ordinal];
            if if overlap {
                feature_start < end && start < feature_end
            } else {
                start <= feature_start && feature_end <= end
            } {
                hits.push(ordinal(feature_ordinal));
            }
        }
        hits.reverse();
        hits
    };
    let query = select("query");
    let subject = select("subject");
    let subject_set = subject.iter().copied().collect::<HashSet<_>>();
    let mut pairs = query
        .iter()
        .flat_map(|feature| state.pair_adjacency.row(*feature as usize))
        .filter(|pair| subject_set.contains(&state.pair_subject_typed[*pair]))
        .map(ordinal)
        .collect::<Vec<_>>();
    pairs.sort_unstable();
    let mut observations = pairs
        .iter()
        .flat_map(|pair| state.pair_observation_adjacency.row(*pair as usize))
        .map(ordinal)
        .collect::<Vec<_>>();
    if order_observations {
        // Pair adjacency groups observations by pair, not by canonical row order.
        observations.sort_unstable();
    }
    Ok((request, query, subject, pairs, observations))
}

fn region_node(
    state: &PreparedState,
    request: &Node,
    query: &[u32],
    subject: &[u32],
    pairs: &[u32],
    observations: &[u32],
) -> Node {
    object(vec![
        ("datasetId", state.data.get("datasetId").unwrap().clone()),
        ("revision", state.data.get("revision").unwrap().clone()),
        ("queryMode", request.get("queryMode").unwrap().clone()),
        ("subjectMode", request.get("subjectMode").unwrap().clone()),
        (
            "queryFeatures",
            array(
                query
                    .iter()
                    .map(|ordinal| rows(&state.data, "features")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "subjectFeatures",
            array(
                subject
                    .iter()
                    .map(|ordinal| rows(&state.data, "features")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "pairs",
            array(
                pairs
                    .iter()
                    .map(|ordinal| rows(&state.data, "anchorPairs")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "observations",
            array(
                observations
                    .iter()
                    .map(|ordinal| rows(&state.data, "observations")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
    ])
}

fn select_regions(state: &PreparedState, request: &Node) -> Result<Node, Vec<Diagnostic>> {
    let (request, query, subject, pairs, observations) = selected_region(state, request, true)?;
    Ok(region_node(
        state,
        &request,
        &query,
        &subject,
        &pairs,
        &observations,
    ))
}

fn count_regions(state: &PreparedState, request: &Node) -> Result<Node, Vec<Diagnostic>> {
    let (_, query, subject, pairs, observations) = selected_region(state, request, false)?;
    Ok(count_node(
        query.len(),
        subject.len(),
        pairs.len(),
        observations.len(),
    ))
}

fn count_node(query: usize, subject: usize, pairs: usize, observations: usize) -> Node {
    object(vec![
        ("queryFeatures", number(query)),
        ("subjectFeatures", number(subject)),
        ("pairs", number(pairs)),
        ("observations", number(observations)),
    ])
}

fn block_data(state: &PreparedState, block_id: &[u16]) -> Result<BlockOrdinals, Vec<Diagnostic>> {
    let Some(block) = state.block_index.get(block_id).copied() else {
        return Err(vec![diagnostic(
            "unresolved-reference",
            path(&[PathPart::Key("blockId")]),
            "Block does not exist.",
            None,
        )]);
    };
    let memberships = state
        .block_membership_adjacency
        .row(block)
        .map(ordinal)
        .collect::<Vec<_>>();
    let mut pairs = memberships
        .iter()
        .map(|ordinal| state.membership_pairs[*ordinal as usize])
        .collect::<Vec<_>>();
    pairs.sort_unstable();
    pairs.dedup();
    let mut observations = memberships
        .iter()
        .flat_map(|ordinal| {
            state
                .membership_observation_adjacency
                .row(*ordinal as usize)
        })
        .map(ordinal)
        .collect::<Vec<_>>();
    observations.sort_unstable();
    observations.dedup();
    Ok((ordinal(block), memberships, pairs, observations))
}

fn select_block(state: &PreparedState, block_id: &Node) -> Result<Node, Vec<Diagnostic>> {
    let Some(block_id) = block_id.string() else {
        return Err(vec![diagnostic(
            "invalid-shape",
            path(&[PathPart::Key("blockId")]),
            "Block ID must be a string.",
            None,
        )]);
    };
    let (block, memberships, pairs, observations) = block_data(state, block_id)?;
    Ok(block_node(
        state,
        block,
        &memberships,
        &pairs,
        &observations,
    ))
}

fn block_node(
    state: &PreparedState,
    block_ordinal: u32,
    memberships: &[u32],
    pairs: &[u32],
    observations: &[u32],
) -> Node {
    let block = &rows(&state.data, "blocks")[block_ordinal as usize];
    let endpoint_ordinals = |side: &str| {
        let mut ordinals = pairs
            .iter()
            .map(|pair| {
                if side == "query" {
                    state.pair_query_typed[*pair as usize]
                } else {
                    state.pair_subject_typed[*pair as usize]
                }
            })
            .collect::<Vec<_>>();
        ordinals
            .sort_by(|left, right| compare_features(&state.data, *left as usize, *right as usize));
        ordinals.dedup();
        ordinals
    };
    let relation = |feature: &Node, region: &Node| {
        let start = feature.get("start").and_then(Node::number).unwrap();
        let end = feature.get("end").and_then(Node::number).unwrap();
        let region_start = region.get("start").and_then(Node::number).unwrap();
        let region_end = region.get("end").and_then(Node::number).unwrap();
        if region_start <= start && end <= region_end {
            "contained"
        } else if start < region_end && region_start < end {
            "overlapping"
        } else {
            "outside"
        }
    };
    object(vec![
        ("datasetId", state.data.get("datasetId").unwrap().clone()),
        ("revision", state.data.get("revision").unwrap().clone()),
        ("block", block.clone()),
        (
            "membershipCoverage",
            block.get("membershipCoverage").unwrap().clone(),
        ),
        (
            "memberships",
            array(
                memberships
                    .iter()
                    .map(|ordinal| rows(&state.data, "memberships")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "pairs",
            array(
                pairs
                    .iter()
                    .map(|ordinal| rows(&state.data, "anchorPairs")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "observations",
            array(
                observations
                    .iter()
                    .map(|ordinal| rows(&state.data, "observations")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "queryFeatures",
            array(
                endpoint_ordinals("query")
                    .iter()
                    .map(|ordinal| rows(&state.data, "features")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "subjectFeatures",
            array(
                endpoint_ordinals("subject")
                    .iter()
                    .map(|ordinal| rows(&state.data, "features")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
        (
            "relations",
            array(
                memberships
                    .iter()
                    .map(|membership_ordinal| {
                        let pair = state.membership_pairs[*membership_ordinal as usize] as usize;
                        let membership =
                            &rows(&state.data, "memberships")[*membership_ordinal as usize];
                        object(vec![
                            ("pairId", membership.get("pairId").unwrap().clone()),
                            (
                                "query",
                                string(relation(
                                    &rows(&state.data, "features")
                                        [state.pair_query_typed[pair] as usize],
                                    block.get("query").unwrap(),
                                )),
                            ),
                            (
                                "subject",
                                string(relation(
                                    &rows(&state.data, "features")
                                        [state.pair_subject_typed[pair] as usize],
                                    block.get("subject").unwrap(),
                                )),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
    ])
}

fn acquire_region_selection(
    state: Rc<PreparedState>,
    request: &Node,
) -> Result<(Node, u32), Vec<Diagnostic>> {
    let (request, query, subject, pairs, observations) = selected_region(&state, request, true)?;
    let handle = STORE.with(|store| {
        let mut store = store.borrow_mut();
        store.selections.insert(SelectionState::Region {
            state: Rc::clone(&state),
            request,
            query,
            subject,
            pairs,
            observations,
        })
    });
    let handle = handle.ok_or_else(|| {
        vec![diagnostic(
            "resource-limit",
            vec![],
            "Selection handle capacity is exhausted.",
            None,
        )]
    })?;
    Ok((selection_reference(&state, handle), handle))
}

fn acquire_block_selection(
    state: Rc<PreparedState>,
    block_id: &Node,
) -> Result<(Node, u32), Vec<Diagnostic>> {
    let Some(block_id) = block_id.string() else {
        return Err(vec![diagnostic(
            "invalid-shape",
            vec![],
            "Block ID must be a string.",
            None,
        )]);
    };
    let (block, memberships, pairs, observations) = block_data(&state, block_id)?;
    let handle = STORE.with(|store| {
        let mut store = store.borrow_mut();
        store.selections.insert(SelectionState::Block {
            state: Rc::clone(&state),
            block,
            memberships,
            pairs,
            observations,
        })
    });
    let handle = handle.ok_or_else(|| {
        vec![diagnostic(
            "resource-limit",
            vec![],
            "Selection handle capacity is exhausted.",
            None,
        )]
    })?;
    Ok((selection_reference(&state, handle), handle))
}

fn selection_reference(state: &PreparedState, handle: u32) -> Node {
    object(vec![
        ("handle", Node::Number(handle as f64)),
        ("datasetId", state.data.get("datasetId").unwrap().clone()),
        ("revision", state.data.get("revision").unwrap().clone()),
    ])
}

fn selection_counts(selection: &SelectionState) -> Result<Node, Vec<Diagnostic>> {
    match selection {
        SelectionState::Region {
            query,
            subject,
            pairs,
            observations,
            ..
        } => Ok(count_node(
            query.len(),
            subject.len(),
            pairs.len(),
            observations.len(),
        )),
        SelectionState::Block { .. } => Err(vec![diagnostic(
            "invalid-selection",
            vec![],
            "Selection kind does not support region counts.",
            None,
        )]),
    }
}

fn materialize_region_selection(selection: &SelectionState) -> Result<Node, Vec<Diagnostic>> {
    match selection {
        SelectionState::Region {
            state,
            request,
            query,
            subject,
            pairs,
            observations,
        } => Ok(region_node(
            state,
            request,
            query,
            subject,
            pairs,
            observations,
        )),
        SelectionState::Block { .. } => Err(vec![diagnostic(
            "invalid-selection",
            vec![],
            "Selection kind is not a region selection.",
            None,
        )]),
    }
}

fn materialize_block_selection(selection: &SelectionState) -> Result<Node, Vec<Diagnostic>> {
    match selection {
        SelectionState::Block {
            state,
            block,
            memberships,
            pairs,
            observations,
        } => Ok(block_node(state, *block, memberships, pairs, observations)),
        SelectionState::Region { .. } => Err(vec![diagnostic(
            "invalid-selection",
            vec![],
            "Selection kind is not a block selection.",
            None,
        )]),
    }
}

fn inspect_region_selection(selection: &SelectionState) -> Result<Node, Vec<Diagnostic>> {
    match selection {
        SelectionState::Region {
            state,
            request,
            query,
            subject,
            pairs,
            observations,
        } => {
            let selected_pairs = pairs.iter().take(25).copied().collect::<Vec<_>>();
            let wanted = selected_pairs.iter().copied().collect::<HashSet<_>>();
            let selected_observations = observations
                .iter()
                .copied()
                .filter(|ordinal| wanted.contains(&state.observation_pairs[*ordinal as usize]))
                .take(50)
                .collect::<Vec<_>>();
            let query_page = query.iter().take(25).copied().collect::<Vec<_>>();
            let subject_page = subject.iter().take(25).copied().collect::<Vec<_>>();
            let mut result = match region_node(
                state,
                request,
                &query_page,
                &subject_page,
                &selected_pairs,
                &selected_observations,
            ) {
                Node::Object(entries) => entries.as_ref().clone(),
                _ => unreachable!(),
            };
            let truncation = [
                query.len() > query_page.len(),
                subject.len() > subject_page.len(),
                pairs.len() > selected_pairs.len(),
                observations.len() > selected_observations.len(),
            ];
            result.push(property(
                "totals",
                count_node(query.len(), subject.len(), pairs.len(), observations.len()),
            ));
            result.push(property(
                "truncated",
                Node::Bool(truncation.into_iter().any(|value| value)),
            ));
            result.push(property(
                "truncation",
                object(vec![
                    ("queryFeatures", Node::Bool(truncation[0])),
                    ("subjectFeatures", Node::Bool(truncation[1])),
                    ("pairs", Node::Bool(truncation[2])),
                    ("observations", Node::Bool(truncation[3])),
                ]),
            ));
            Ok(object_units(result))
        }
        SelectionState::Block { .. } => Err(vec![diagnostic(
            "invalid-selection",
            vec![],
            "Selection kind is not a region selection.",
            None,
        )]),
    }
}

fn detail_feature(feature: &Node) -> Node {
    object(vec![
        (
            "annotationSetId",
            feature.get("annotationSetId").unwrap().clone(),
        ),
        ("id", feature.get("id").unwrap().clone()),
        ("sequence", feature.get("sequence").unwrap().clone()),
        ("start", feature.get("start").unwrap().clone()),
        ("end", feature.get("end").unwrap().clone()),
        ("kind", feature.get("kind").unwrap().clone()),
        ("strand", feature.get("strand").unwrap().clone()),
    ])
}

fn build_detail_table(state: &PreparedState, request: &Node) -> Result<Node, Vec<Diagnostic>> {
    let (_request, query, subject, pairs, observations) = selected_region(state, request, true)?;
    let table = object(vec![
        ("datasetId", state.data.get("datasetId").unwrap().clone()),
        ("revision", state.data.get("revision").unwrap().clone()),
        (
            "queryFeatures",
            array(
                query
                    .iter()
                    .map(|ordinal| {
                        detail_feature(&rows(&state.data, "features")[*ordinal as usize])
                    })
                    .collect(),
            ),
        ),
        (
            "subjectFeatures",
            array(
                subject
                    .iter()
                    .map(|ordinal| {
                        detail_feature(&rows(&state.data, "features")[*ordinal as usize])
                    })
                    .collect(),
            ),
        ),
        (
            "pairs",
            array(
                pairs
                    .iter()
                    .map(|ordinal| {
                        let pair = &rows(&state.data, "anchorPairs")[*ordinal as usize];
                        object(vec![
                            ("id", pair.get("id").unwrap().clone()),
                            (
                                "query",
                                detail_feature(
                                    &rows(&state.data, "features")
                                        [state.pair_query_typed[*ordinal as usize] as usize],
                                ),
                            ),
                            (
                                "subject",
                                detail_feature(
                                    &rows(&state.data, "features")
                                        [state.pair_subject_typed[*ordinal as usize] as usize],
                                ),
                            ),
                            (
                                "observationIds",
                                array(
                                    state
                                        .pair_observation_adjacency
                                        .row(*ordinal as usize)
                                        .map(|observation| {
                                            rows(&state.data, "observations")[observation]
                                                .get("id")
                                                .unwrap()
                                                .clone()
                                        })
                                        .collect(),
                                ),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "observations",
            array(
                observations
                    .iter()
                    .map(|ordinal| rows(&state.data, "observations")[*ordinal as usize].clone())
                    .collect(),
            ),
        ),
    ]);
    Ok(object(vec![("table", table), ("probe", Node::Null)]))
}

fn allocation_inventory(state: &PreparedState, _argument: &Node) -> Result<Node, Vec<Diagnostic>> {
    let index_elements = state
        .intervals
        .values()
        .flat_map(HashMap::values)
        .map(IntervalIndex::length)
        .sum::<usize>();
    let adjacency_elements = state.pair_query_typed.len()
        + state.pair_subject_typed.len()
        + state.observation_pairs.len()
        + state.membership_pairs.len()
        + state.pair_adjacency.length()
        + state.pair_observation_adjacency.length()
        + state.block_membership_adjacency.length()
        + state.membership_observation_adjacency.length();
    let lookup_index_bytes = state.lookup_index_key_bytes + state.lookup_index_map_bytes;
    Ok(object(vec![
        ("canonicalOwner", string("rust-rows")),
        ("canonicalRowMirror", Node::Bool(false)),
        ("construction", string("dense")),
        (
            "stores",
            object(vec![
                (
                    "coordinates",
                    object(vec![
                        ("backing", string("typed")),
                        ("elementType", string("f64")),
                        ("length", number(state.coordinates.length())),
                        ("owner", string("prepared")),
                        (
                            "consumers",
                            array(
                                ["P", "S", "Q", "I", "B", "R", "L"]
                                    .into_iter()
                                    .map(string)
                                    .collect(),
                            ),
                        ),
                    ]),
                ),
                (
                    "indexes",
                    object(vec![
                        ("backing", string("typed")),
                        ("elementType", string("f64 + u32")),
                        ("length", number(index_elements)),
                        ("owner", string("prepared")),
                        (
                            "consumers",
                            array(["P", "Q", "I", "R"].into_iter().map(string).collect()),
                        ),
                    ]),
                ),
                (
                    "lookups",
                    object(vec![
                        ("backing", string("hash-map")),
                        ("keyType", string("utf16")),
                        ("entryType", string("usize")),
                        (
                            "entries",
                            number(state.feature_index.len() + state.block_index.len()),
                        ),
                        ("keyBytes", number(state.lookup_index_key_bytes)),
                        ("mapBytes", number(state.lookup_index_map_bytes)),
                        ("ownedBytes", number(lookup_index_bytes)),
                        ("owner", string("prepared")),
                        (
                            "consumers",
                            array(["P", "lookup", "I", "B"].into_iter().map(string).collect()),
                        ),
                    ]),
                ),
                (
                    "adjacency",
                    object(vec![
                        ("backing", string("typed")),
                        ("elementType", string("u32")),
                        ("length", number(adjacency_elements)),
                        ("owner", string("prepared")),
                        (
                            "membershipCitationOrdinals",
                            number(state.membership_observation_adjacency.ordinals.len()),
                        ),
                        (
                            "consumers",
                            array(["P", "Q", "I", "B", "R"].into_iter().map(string).collect()),
                        ),
                    ]),
                ),
                (
                    "selections",
                    object(vec![
                        ("backing", string("typed")),
                        ("elementType", string("u32")),
                        ("owner", string("selection")),
                        ("length", string("per selection")),
                        (
                            "retention",
                            string(
                                "pins complete Rust prepared rows and typed stores until selection disposal",
                            ),
                        ),
                        (
                            "consumers",
                            array(["I", "B", "R"].into_iter().map(string).collect()),
                        ),
                    ]),
                ),
            ]),
        ),
        (
            "demand",
            object(vec![(
                "counts",
                object(vec![
                    ("featureOrdinalArrays", Node::Bool(true)),
                    ("subjectSet", Node::Bool(true)),
                    ("selectedPairOrObservationArrays", Node::Bool(true)),
                    ("selectionHandle", Node::Bool(false)),
                ]),
            )]),
        ),
    ]))
}

fn memory_stats_response() -> Vec<u8> {
    let stats = STORE.with(|store| {
        let store = store.borrow();
        let mut owners = HashMap::new();
        for state in store.datasets.values() {
            owners.insert(Rc::as_ptr(state) as usize, state);
        }
        let mut aggregate_copies = store.datasets.len();
        let mut selection_ordinal_elements = 0;
        for selection in store.selections.values() {
            let state = match selection {
                SelectionState::Region {
                    state,
                    query,
                    subject,
                    pairs,
                    observations,
                    ..
                } => {
                    selection_ordinal_elements +=
                        query.len() + subject.len() + pairs.len() + observations.len();
                    state
                }
                SelectionState::Block {
                    state,
                    memberships,
                    pairs,
                    observations,
                    ..
                } => {
                    selection_ordinal_elements +=
                        memberships.len() + pairs.len() + observations.len();
                    state
                }
            };
            owners.insert(Rc::as_ptr(state) as usize, state);
            aggregate_copies += 1;
        }
        let canonical_wire_bytes = owners
            .values()
            .map(|state| state.canonical_wire_bytes)
            .sum::<usize>();
        let canonical_owned_bytes = owners
            .values()
            .map(|state| state.canonical_owned_bytes)
            .sum::<usize>();
        let lookup_index_key_bytes = owners
            .values()
            .map(|state| state.lookup_index_key_bytes)
            .sum::<usize>();
        let lookup_index_map_bytes = owners
            .values()
            .map(|state| state.lookup_index_map_bytes)
            .sum::<usize>();
        let lookup_index_bytes = lookup_index_key_bytes + lookup_index_map_bytes;
        let canonical_unique_container_nodes = owners
            .values()
            .map(|state| state.canonical_graph_stats.unique_container_nodes)
            .sum::<usize>();
        let canonical_container_references = owners
            .values()
            .map(|state| state.canonical_graph_stats.container_references)
            .sum::<usize>();
        let canonical_shared_container_nodes = owners
            .values()
            .map(|state| state.canonical_graph_stats.shared_container_nodes)
            .sum::<usize>();
        let canonical_reused_container_references = owners
            .values()
            .map(|state| state.canonical_graph_stats.reused_container_references)
            .sum::<usize>();
        let typed_store_bytes = owners
            .values()
            .map(|state| typed_store_bytes(state))
            .sum::<usize>();
        let selection_ordinal_bytes = selection_ordinal_elements * std::mem::size_of::<u32>();
        object(vec![
            ("livePreparedHandles", number(store.datasets.len())),
            ("liveSelectionHandles", number(store.selections.len())),
            ("canonicalRowMirrorsInJs", number(0)),
            ("uniqueRevisionOwners", number(owners.len())),
            ("aggregateRetainedRevisionCopies", number(aggregate_copies)),
            ("liveCanonicalWireBytes", number(canonical_wire_bytes)),
            ("liveCanonicalOwnedBytes", number(canonical_owned_bytes)),
            ("liveLookupIndexKeyBytes", number(lookup_index_key_bytes)),
            ("liveLookupIndexMapBytes", number(lookup_index_map_bytes)),
            ("liveLookupIndexBytes", number(lookup_index_bytes)),
            (
                "liveCanonicalUniqueContainerNodes",
                number(canonical_unique_container_nodes),
            ),
            (
                "liveCanonicalContainerReferences",
                number(canonical_container_references),
            ),
            (
                "liveCanonicalSharedContainerNodes",
                number(canonical_shared_container_nodes),
            ),
            (
                "liveCanonicalReusedContainerReferences",
                number(canonical_reused_container_references),
            ),
            ("liveTypedStoreBytes", number(typed_store_bytes)),
            (
                "liveSelectionOrdinalElements",
                number(selection_ordinal_elements),
            ),
            ("liveSelectionOrdinalBytes", number(selection_ordinal_bytes)),
            (
                "estimatedLiveRustOwnedBytes",
                number(
                    canonical_owned_bytes
                        + lookup_index_bytes
                        + typed_store_bytes
                        + selection_ordinal_bytes,
                ),
            ),
            (
                "rustAllocatorLiveBytes",
                u64_number(ALLOCATOR_LIVE_BYTES.load(AtomicOrdering::Relaxed)),
            ),
            (
                "rustAllocatorPeakBytes",
                u64_number(ALLOCATOR_PEAK_BYTES.load(AtomicOrdering::Relaxed)),
            ),
            (
                "rustAllocatorAllocationCalls",
                u64_number(ALLOCATOR_ALLOCATION_CALLS.load(AtomicOrdering::Relaxed)),
            ),
            (
                "rustAllocatorCumulativeAllocatedBytes",
                u64_number(ALLOCATOR_CUMULATIVE_ALLOCATED_BYTES.load(AtomicOrdering::Relaxed)),
            ),
            (
                "nativeProcessRssBytes",
                optional_u64_node(native_process_rss_bytes()),
            ),
            (
                "nativeProcessPeakRssBytes",
                optional_u64_node(native_process_peak_rss_bytes()),
            ),
            ("wasmCommittedBytes", u64_number(wasm_committed_bytes())),
        ])
    });
    encode_node_response(&stats)
}

fn u64_number(value: u64) -> Node {
    Node::Number(value.min(9_007_199_254_740_991) as f64)
}

fn optional_u64_node(value: Option<u64>) -> Node {
    value.map_or(Node::Null, u64_number)
}

#[cfg(all(target_os = "linux", not(target_arch = "wasm32")))]
fn native_process_rss_bytes() -> Option<u64> {
    let statm = std::fs::read_to_string("/proc/self/statm").ok()?;
    let resident_pages = statm.split_whitespace().nth(1)?.parse::<u64>().ok()?;
    let page_size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    (page_size > 0).then(|| resident_pages.saturating_mul(page_size as u64))
}

#[cfg(not(all(target_os = "linux", not(target_arch = "wasm32"))))]
fn native_process_rss_bytes() -> Option<u64> {
    None
}

#[cfg(all(unix, not(target_arch = "wasm32")))]
fn native_process_peak_rss_bytes() -> Option<u64> {
    let mut usage = std::mem::MaybeUninit::<libc::rusage>::uninit();
    if unsafe { libc::getrusage(libc::RUSAGE_SELF, usage.as_mut_ptr()) } != 0 {
        return None;
    }
    let usage = unsafe { usage.assume_init() };
    #[cfg(target_os = "macos")]
    {
        u64::try_from(usage.ru_maxrss).ok()
    }
    #[cfg(not(target_os = "macos"))]
    {
        u64::try_from(usage.ru_maxrss).ok()?.checked_mul(1024)
    }
}

#[cfg(not(all(unix, not(target_arch = "wasm32"))))]
fn native_process_peak_rss_bytes() -> Option<u64> {
    None
}

fn typed_store_bytes(state: &PreparedState) -> usize {
    let interval_bytes = state
        .intervals
        .values()
        .flat_map(HashMap::values)
        .map(|index| {
            index.ordinals.len() * std::mem::size_of::<u32>()
                + index.max_end.len() * std::mem::size_of::<f64>()
        })
        .sum::<usize>();
    let adjacency_bytes = |adjacency: &Adjacency| {
        (adjacency.offsets.len() + adjacency.ordinals.len()) * std::mem::size_of::<u32>()
    };
    state.coordinates.length() * std::mem::size_of::<f64>()
        + interval_bytes
        + (state.pair_query_typed.len()
            + state.pair_subject_typed.len()
            + state.observation_pairs.len()
            + state.membership_pairs.len())
            * std::mem::size_of::<u32>()
        + adjacency_bytes(&state.pair_adjacency)
        + adjacency_bytes(&state.pair_observation_adjacency)
        + adjacency_bytes(&state.block_membership_adjacency)
        + adjacency_bytes(&state.membership_observation_adjacency)
}

#[derive(Clone, Copy, Default)]
struct CanonicalGraphStats {
    unique_container_nodes: usize,
    container_references: usize,
    shared_container_nodes: usize,
    reused_container_references: usize,
}

fn canonical_graph_stats(node: &Node) -> CanonicalGraphStats {
    fn visit(node: &Node, references: &mut HashMap<usize, usize>) {
        match node {
            Node::Array(values) => {
                let identity = Rc::as_ptr(values) as usize;
                let count = references.entry(identity).or_insert(0);
                *count += 1;
                if *count == 1 {
                    for value in values.iter() {
                        visit(value, references);
                    }
                }
            }
            Node::Object(entries) => {
                let identity = Rc::as_ptr(entries) as usize;
                let count = references.entry(identity).or_insert(0);
                *count += 1;
                if *count == 1 {
                    for (_, value) in entries.iter() {
                        visit(value, references);
                    }
                }
            }
            Node::Null | Node::Bool(_) | Node::Number(_) | Node::String(_) => {}
        }
    }

    let mut references = HashMap::new();
    visit(node, &mut references);
    CanonicalGraphStats {
        unique_container_nodes: references.len(),
        container_references: references.values().sum(),
        shared_container_nodes: references.values().filter(|count| **count > 1).count(),
        reused_container_references: references.values().map(|count| count - 1).sum(),
    }
}

#[cfg(target_arch = "wasm32")]
fn wasm_committed_bytes() -> u64 {
    (core::arch::wasm32::memory_size(0) as u64) * 65_536
}

#[cfg(not(target_arch = "wasm32"))]
fn wasm_committed_bytes() -> u64 {
    0
}

fn layout_parallel(state: &PreparedState, options: &Node) -> Result<Node, Vec<Diagnostic>> {
    let diagnostics = validate_named_shape(options, "LayoutOptionsData");
    if !diagnostics.is_empty() {
        return Err(diagnostics);
    }
    let numeric = |name: &str, default: Option<f64>| -> Result<f64, Vec<Diagnostic>> {
        let value = options
            .get(name)
            .and_then(Node::number)
            .or(default)
            .ok_or_else(|| {
                vec![diagnostic(
                    "invalid-shape",
                    path(&[PathPart::Key(name)]),
                    "Required field is absent.",
                    None,
                )]
            })?;
        if !value.is_finite() || value < 0.0 {
            return Err(vec![diagnostic(
                "invalid-size",
                path(&[PathPart::Key(name)]),
                "Dimensions/options must be finite nonnegative numbers.",
                None,
            )]);
        }
        Ok(value)
    };
    let viewport_width = numeric("width", None)?;
    let viewport_height = numeric("height", None)?;
    let pad = numeric("horizontalPadding", Some(16.0))?;
    let vertical = numeric("verticalPadding", Some(32.0))?;
    let track_height = numeric("trackHeight", Some(12.0))?;
    let requested_gap = numeric("gap", Some(12.0))?;
    let width = viewport_width - 2.0 * pad;
    let query_inner_y = vertical + track_height;
    let subject_y = viewport_height - vertical - track_height;
    if !(width > 0.0 && subject_y > query_inner_y) {
        return Ok(object(vec![
            ("tracks", array(vec![])),
            ("ribbons", array(vec![])),
            ("scale", Node::Number(0.0)),
            ("effectiveGap", Node::Number(0.0)),
            ("status", string("suspended")),
            ("reason", string("insufficient-size")),
        ]));
    }
    let summary = summarize(state, &Node::Null)?;
    let rows_for = |side: &str| {
        summary
            .get(side)
            .and_then(Node::array)
            .unwrap()
            .iter()
            .filter(|row| !matches!(row.get("displayDomain"), Some(Node::Null)))
            .cloned()
            .collect::<Vec<_>>()
    };
    let role_rows = HashMap::from([
        ("query", rows_for("query")),
        ("subject", rows_for("subject")),
    ]);
    let max_count = role_rows.values().map(Vec::len).max().unwrap_or(0);
    let gaps = max_count.saturating_sub(1);
    let gap = if gaps > 0 && requested_gap * gaps as f64 >= width {
        requested_gap.min(width / (2.0 * gaps.max(1) as f64))
    } else {
        requested_gap
    };
    let mut scale_value = f64::INFINITY;
    for side in ["query", "subject"] {
        let lengths = role_rows[side]
            .iter()
            .map(|row| {
                let domain = row.get("displayDomain").unwrap();
                domain.get("end").and_then(Node::number).unwrap()
                    - domain.get("start").and_then(Node::number).unwrap()
            })
            .collect::<Vec<_>>();
        if lengths.is_empty() {
            continue;
        }
        let maximum = lengths.iter().copied().fold(0.0_f64, f64::max);
        let normalized = lengths.iter().map(|value| value / maximum).sum::<f64>();
        scale_value = scale_value
            .min((width - gap * lengths.len().saturating_sub(1) as f64) / normalized / maximum);
    }
    if role_rows.values().any(|rows| !rows.is_empty())
        && (!scale_value.is_finite() || scale_value <= 0.0)
    {
        return Err(vec![diagnostic(
            "resource-limit",
            vec![],
            "Viewport scale cannot be represented by finite positive binary64 geometry.",
            None,
        )]);
    }
    if role_rows.values().all(Vec::is_empty) {
        scale_value = 0.0;
    }
    let mut tracks = Vec::new();
    let mut track_map: TrackState = HashMap::new();
    for side in ["query", "subject"] {
        let mut x = pad;
        let mut map = HashMap::new();
        for row in &role_rows[side] {
            let domain = row.get("displayDomain").unwrap();
            let start = domain.get("start").and_then(Node::number).unwrap();
            let end = domain.get("end").and_then(Node::number).unwrap();
            let track_width = (end - start) * scale_value;
            let sequence = row.get("sequence").unwrap().clone();
            let sequence_id = text(&sequence, "sequenceId").unwrap().to_vec();
            tracks.push(object(vec![
                ("side", string(side)),
                ("sequence", sequence.clone()),
                ("domain", domain.clone()),
                ("x", Node::Number(x)),
                (
                    "y",
                    Node::Number(if side == "query" { vertical } else { subject_y }),
                ),
                ("width", Node::Number(track_width)),
                ("height", Node::Number(track_height)),
                ("extentBasis", row.get("extentBasis").unwrap().clone()),
            ]));
            map.insert(sequence_id, (x, start, track_width, sequence));
            x += track_width + gap;
        }
        track_map.insert(side, map);
    }
    let visible = if let Some(ids) = options
        .get("visibleBlockIds")
        .filter(|value| !matches!(value, Node::Null))
    {
        let mut set = HashSet::new();
        for id in ids.array().ok_or_else(|| {
            vec![diagnostic(
                "invalid-shape",
                path(&[PathPart::Key("visibleBlockIds")]),
                "Unexpected value type.",
                None,
            )]
        })? {
            let id = id
                .string()
                .ok_or_else(|| {
                    vec![diagnostic(
                        "invalid-shape",
                        path(&[PathPart::Key("visibleBlockIds")]),
                        "Unexpected value type.",
                        None,
                    )]
                })?
                .to_vec();
            if !state.block_index.contains_key(&id) || !set.insert(id) {
                return Err(vec![diagnostic(
                    "invalid-filter",
                    path(&[PathPart::Key("visibleBlockIds")]),
                    "Block filters require unique existing IDs.",
                    None,
                )]);
            }
        }
        Some(set)
    } else {
        None
    };
    let mut ribbons = Vec::new();
    for (order, block) in rows(&state.data, "blocks").iter().enumerate() {
        if visible
            .as_ref()
            .is_some_and(|set| !set.contains(text(block, "id").unwrap()))
        {
            continue;
        }
        let query_region = block.get("query").unwrap();
        let subject_region = block.get("subject").unwrap();
        let query_track =
            &track_map["query"][text(query_region.get("sequence").unwrap(), "sequenceId").unwrap()];
        let subject_track = &track_map["subject"]
            [text(subject_region.get("sequence").unwrap(), "sequenceId").unwrap()];
        let q0 = query_track.0
            + (query_region.get("start").and_then(Node::number).unwrap() - query_track.1)
                * scale_value;
        let q1 = query_track.0
            + (query_region.get("end").and_then(Node::number).unwrap() - query_track.1)
                * scale_value;
        let s0 = subject_track.0
            + (subject_region.get("start").and_then(Node::number).unwrap() - subject_track.1)
                * scale_value;
        let s1 = subject_track.0
            + (subject_region.get("end").and_then(Node::number).unwrap() - subject_track.1)
                * scale_value;
        let reverse = block
            .get("orientation")
            .and_then(Node::string)
            .is_some_and(|value| utf16_eq(value, "reverse"));
        let unknown = block
            .get("orientation")
            .and_then(Node::string)
            .is_some_and(|value| utf16_eq(value, "unknown"));
        let bottom_first = if reverse { s1 } else { s0 };
        let bottom_second = if reverse { s0 } else { s1 };
        let first_y = query_inner_y + 0.45 * (subject_y - query_inner_y);
        let second_y = query_inner_y + 0.55 * (subject_y - query_inner_y);
        let command = |values: Vec<Node>| array(values);
        ribbons.push(object(vec![
            ("blockId", block.get("id").unwrap().clone()),
            ("order", number(order)),
            ("orientation", block.get("orientation").unwrap().clone()),
            ("dashed", Node::Bool(unknown)),
            (
                "label",
                if unknown {
                    string("orientation unknown")
                } else {
                    block.get("orientation").unwrap().clone()
                },
            ),
            (
                "commands",
                array(vec![
                    command(vec![
                        string("M"),
                        Node::Number(q0),
                        Node::Number(query_inner_y),
                    ]),
                    command(vec![
                        string("C"),
                        Node::Number(q0),
                        Node::Number(first_y),
                        Node::Number(bottom_first),
                        Node::Number(second_y),
                        Node::Number(bottom_first),
                        Node::Number(subject_y),
                    ]),
                    command(vec![
                        string("L"),
                        Node::Number(bottom_second),
                        Node::Number(subject_y),
                    ]),
                    command(vec![
                        string("C"),
                        Node::Number(bottom_second),
                        Node::Number(second_y),
                        Node::Number(q1),
                        Node::Number(first_y),
                        Node::Number(q1),
                        Node::Number(query_inner_y),
                    ]),
                    command(vec![string("Z")]),
                ]),
            ),
            (
                "bounds",
                object(vec![
                    ("x", Node::Number(q0.min(s0))),
                    ("y", Node::Number(query_inner_y)),
                    ("width", Node::Number(q1.max(s1) - q0.min(s0))),
                    ("height", Node::Number(subject_y - query_inner_y)),
                ]),
            ),
            ("fillRule", string("nonzero")),
            ("opacity", Node::Number(0.6)),
        ]));
    }
    let unavailable = |side: &str| {
        array(
            summary
                .get(side)
                .and_then(Node::array)
                .unwrap()
                .iter()
                .filter(|row| matches!(row.get("displayDomain"), Some(Node::Null)))
                .map(|row| row.get("sequence").unwrap().clone())
                .collect(),
        )
    };
    Ok(object(vec![
        ("tracks", array(tracks)),
        ("ribbons", array(ribbons.clone())),
        ("scale", Node::Number(scale_value)),
        ("effectiveGap", Node::Number(gap)),
        ("status", string("ready")),
        (
            "emptyLabel",
            if !ribbons.is_empty() {
                Node::Null
            } else if !track_map.values().all(HashMap::is_empty) {
                string("No blocks")
            } else {
                string("No available extents")
            },
        ),
        (
            "unavailable",
            object(vec![
                ("query", unavailable("query")),
                ("subject", unavailable("subject")),
            ]),
        ),
    ]))
}

fn authority() -> Value {
    serde_json::from_str(AUTHORITY_JSON).expect("generated authority is valid JSON")
}

fn check_expanded_node_limit(node: &Node, limit: u64) -> Result<u64, ()> {
    fn count(node: &Node, limit: u64, memo: &mut HashMap<usize, u64>) -> Result<u64, ()> {
        match node {
            Node::Null | Node::Bool(_) | Node::Number(_) | Node::String(_) => {
                if 1 > limit {
                    Err(())
                } else {
                    Ok(1)
                }
            }
            Node::Array(values) => {
                let shared = Rc::strong_count(values) > 1;
                let identity = Rc::as_ptr(values) as usize;
                if shared && let Some(&total) = memo.get(&identity) {
                    return if total > limit { Err(()) } else { Ok(total) };
                }
                let mut total = 1_u64;
                if total > limit {
                    return Err(());
                }
                for value in values.iter() {
                    total = total.saturating_add(count(value, limit, memo)?);
                    if total > limit {
                        return Err(());
                    }
                }
                if shared {
                    memo.insert(identity, total);
                }
                Ok(total)
            }
            Node::Object(entries) => {
                let shared = Rc::strong_count(entries) > 1;
                let identity = Rc::as_ptr(entries) as usize;
                if shared && let Some(&total) = memo.get(&identity) {
                    return if total > limit { Err(()) } else { Ok(total) };
                }
                let mut total = 1_u64;
                if total > limit {
                    return Err(());
                }
                for (_, value) in entries.iter() {
                    total = total.saturating_add(count(value, limit, memo)?);
                    if total > limit {
                        return Err(());
                    }
                }
                if shared {
                    memo.insert(identity, total);
                }
                Ok(total)
            }
        }
    }

    let mut memo = HashMap::new();
    count(node, limit, &mut memo)
}

fn validate(input: &Node) -> Vec<Diagnostic> {
    if let Some(version) = input.get("schemaVersion").and_then(Node::string)
        && !utf16_eq(version, "0.1.0")
    {
        return vec![diagnostic(
            "unsupported-schema",
            path(&[PathPart::Key("schemaVersion")]),
            "Only schemaVersion 0.1.0 is supported.",
            None,
        )];
    }
    if check_expanded_node_limit(input, NODE_LIMIT).is_err() {
        return vec![diagnostic(
            "resource-limit",
            vec![],
            "Input exceeds the explicit node/depth limit.",
            None,
        )];
    }
    let authority = authority();
    let mut diagnostics = Vec::new();
    let mut remaining_nodes = NODE_LIMIT;
    validate_shape(
        input,
        authority.get("SyntenyDataset").unwrap(),
        authority.get("SyntenyDataset").unwrap(),
        &mut vec![],
        input,
        &mut diagnostics,
        &mut remaining_nodes,
    );
    if diagnostics.is_empty() {
        let _ = validate_semantics(input, &mut diagnostics);
    }
    bounded(diagnostics)
}

struct SemanticIndexes {
    feature_index: ProfiledHashMap<Vec<u16>, usize, RandomState>,
    block_index: ProfiledHashMap<Vec<u16>, usize, RandomState>,
    pair_index: ProfiledHashMap<Vec<u16>, usize, RandomState>,
    observation_index: ProfiledHashMap<Vec<u16>, usize, RandomState>,
}

fn validate_for_preparation(input: &Node) -> Result<SemanticIndexes, Vec<Diagnostic>> {
    if let Some(version) = input.get("schemaVersion").and_then(Node::string)
        && !utf16_eq(version, "0.1.0")
    {
        return Err(vec![diagnostic(
            "unsupported-schema",
            path(&[PathPart::Key("schemaVersion")]),
            "Only schemaVersion 0.1.0 is supported.",
            None,
        )]);
    }
    if input
        .get("features")
        .and_then(Node::array)
        .is_some_and(|features| features.len() > FEATURE_LIMIT)
    {
        return Err(vec![diagnostic(
            "resource-limit",
            vec![],
            "Qualification dataset/revision exceeds 200000 total canonical features.",
            None,
        )]);
    }
    if check_expanded_node_limit(input, NODE_LIMIT).is_err() {
        return Err(vec![diagnostic(
            "resource-limit",
            vec![],
            "Input exceeds the explicit node/depth limit.",
            None,
        )]);
    }
    let authority = authority();
    let mut diagnostics = Vec::new();
    let mut remaining_nodes = NODE_LIMIT;
    validate_shape(
        input,
        authority.get("SyntenyDataset").unwrap(),
        authority.get("SyntenyDataset").unwrap(),
        &mut vec![],
        input,
        &mut diagnostics,
        &mut remaining_nodes,
    );
    if !diagnostics.is_empty() {
        return Err(bounded(diagnostics));
    }
    let indexes = validate_semantics(input, &mut diagnostics);
    if diagnostics.is_empty() {
        Ok(indexes)
    } else {
        Err(bounded(diagnostics))
    }
}

fn validate_named_shape(input: &Node, name: &str) -> Vec<Diagnostic> {
    if check_expanded_node_limit(input, NODE_LIMIT).is_err() {
        return vec![diagnostic(
            "resource-limit",
            vec![],
            "Input exceeds the explicit node/depth limit.",
            None,
        )];
    }
    let authority = authority();
    let schema = authority
        .get(name)
        .unwrap_or_else(|| panic!("generated authority is missing {name}"));
    let mut diagnostics = Vec::new();
    let mut remaining_nodes = NODE_LIMIT;
    validate_shape(
        input,
        schema,
        schema,
        &mut vec![],
        input,
        &mut diagnostics,
        &mut remaining_nodes,
    );
    bounded(diagnostics)
}

fn validate_shape(
    value: &Node,
    schema: &Value,
    root: &Value,
    path_parts: &mut Vec<Node>,
    data: &Node,
    errors: &mut Vec<Diagnostic>,
    remaining_nodes: &mut u64,
) {
    if errors.len() > DIAGNOSTIC_LIMIT {
        return;
    }
    if let Some(reference) = schema.get("$ref").and_then(Value::as_str) {
        let mut target = root;
        if reference != "#" {
            for token in reference.trim_start_matches("#/").split('/') {
                target = &target[token.replace("~1", "/").replace("~0", "~")];
            }
        }
        validate_shape(
            value,
            target,
            root,
            path_parts,
            data,
            errors,
            remaining_nodes,
        );
        return;
    }
    if let Some(branches) = schema.get("anyOf").and_then(Value::as_array) {
        for branch in branches {
            let mut trial = Vec::new();
            let mut branch_budget = *remaining_nodes;
            validate_shape(
                value,
                branch,
                root,
                path_parts,
                data,
                &mut trial,
                &mut branch_budget,
            );
            if trial.is_empty() {
                *remaining_nodes = branch_budget;
                return;
            }
            if trial.iter().any(|item| item.code == "resource-limit") {
                *remaining_nodes = 0;
                errors.extend(trial);
                return;
            }
        }
        errors.push(diagnostic(
            "invalid-shape",
            path_parts.clone(),
            "Value does not match an allowed shape.",
            Some(data),
        ));
        return;
    }
    if *remaining_nodes == 0 {
        errors.push(diagnostic(
            "resource-limit",
            path_parts.clone(),
            "Input exceeds the explicit node/depth limit.",
            Some(data),
        ));
        return;
    }
    *remaining_nodes -= 1;
    if let Some(expected) = schema.get("const")
        && !node_matches_json(value, expected)
    {
        errors.push(diagnostic(
            "invalid-shape",
            path_parts.clone(),
            "Unexpected literal.",
            Some(data),
        ));
        return;
    }
    if let Some(values) = schema.get("enum").and_then(Value::as_array)
        && !values
            .iter()
            .any(|expected| node_matches_json(value, expected))
    {
        errors.push(diagnostic(
            "invalid-shape",
            path_parts.clone(),
            "Unexpected enum value.",
            Some(data),
        ));
        return;
    }
    if let Some(types) = schema.get("type") {
        let matches = match types {
            Value::String(expected) => type_matches(value, expected),
            Value::Array(expected) => expected
                .iter()
                .filter_map(Value::as_str)
                .any(|expected| type_matches(value, expected)),
            _ => true,
        };
        if !matches {
            errors.push(diagnostic(
                "invalid-shape",
                path_parts.clone(),
                "Unexpected value type.",
                Some(data),
            ));
            return;
        }
    }
    if let Node::Number(number) = value {
        let invalid = !number.is_finite()
            || schema
                .get("minimum")
                .and_then(Value::as_f64)
                .is_some_and(|min| *number < min)
            || schema
                .get("maximum")
                .and_then(Value::as_f64)
                .is_some_and(|max| *number > max);
        if invalid {
            errors.push(diagnostic(
                "invalid-shape",
                path_parts.clone(),
                "Number outside allowed bounds.",
                Some(data),
            ));
            return;
        }
    }
    if let Node::String(string) = value {
        let too_short = schema
            .get("minLength")
            .and_then(Value::as_u64)
            .is_some_and(|minimum| string.len() < minimum as usize);
        let pattern_bad = schema
            .get("pattern")
            .and_then(Value::as_str)
            .is_some_and(|pattern| {
                pattern == "^[0-9a-fA-F]{64}$"
                    && !(string.len() == 64
                        && string
                            .iter()
                            .all(|unit| (*unit as u8).is_ascii_hexdigit() && *unit <= 0x7f))
            });
        if too_short || pattern_bad {
            errors.push(diagnostic(
                "invalid-shape",
                path_parts.clone(),
                "String does not satisfy its constraints.",
                Some(data),
            ));
            return;
        }
    }
    match value {
        Node::Array(items) => {
            if schema
                .get("minItems")
                .and_then(Value::as_u64)
                .is_some_and(|minimum| items.len() < minimum as usize)
            {
                errors.push(diagnostic(
                    "invalid-shape",
                    path_parts.clone(),
                    "Array has too few members.",
                    Some(data),
                ));
                return;
            }
            if schema
                .get("maxItems")
                .and_then(Value::as_u64)
                .is_some_and(|maximum| items.len() > maximum as usize)
            {
                errors.push(diagnostic(
                    "invalid-shape",
                    path_parts.clone(),
                    "Array has too many members.",
                    Some(data),
                ));
                return;
            }
            if let Some(prefix_items) = schema.get("prefixItems").and_then(Value::as_array) {
                for (index, (item, item_schema)) in
                    items.iter().zip(prefix_items.iter()).enumerate()
                {
                    path_parts.push(number(index));
                    validate_shape(
                        item,
                        item_schema,
                        root,
                        path_parts,
                        data,
                        errors,
                        remaining_nodes,
                    );
                    path_parts.pop();
                    if errors.len() > DIAGNOSTIC_LIMIT
                        || errors
                            .last()
                            .is_some_and(|item| item.code == "resource-limit")
                    {
                        break;
                    }
                }
            }
            if let Some(item_schema) = schema.get("items").filter(|value| value.is_object()) {
                for (index, item) in items.iter().enumerate() {
                    path_parts.push(number(index));
                    validate_shape(
                        item,
                        item_schema,
                        root,
                        path_parts,
                        data,
                        errors,
                        remaining_nodes,
                    );
                    path_parts.pop();
                    if errors.len() > DIAGNOSTIC_LIMIT
                        || errors
                            .last()
                            .is_some_and(|item| item.code == "resource-limit")
                    {
                        break;
                    }
                }
            }
        }
        Node::Object(entries) => {
            let properties = schema.get("properties").and_then(Value::as_object);
            if let Some(required) = schema.get("required").and_then(Value::as_array) {
                for key in required.iter().filter_map(Value::as_str) {
                    if !entries
                        .iter()
                        .any(|(candidate, _)| utf16_eq(candidate, key))
                    {
                        path_parts.push(string(key));
                        errors.push(diagnostic(
                            "invalid-shape",
                            path_parts.clone(),
                            "Required field is absent.",
                            Some(data),
                        ));
                        path_parts.pop();
                    }
                }
            }
            let mut sorted: Vec<_> = entries.iter().collect();
            sorted.sort_by(|left, right| left.0.cmp(&right.0));
            for (key, child) in sorted {
                path_parts.push(Node::String(key.to_vec()));
                if let Some(property_schema) =
                    properties.and_then(|value| schema_property(value, key))
                {
                    validate_shape(
                        child,
                        property_schema,
                        root,
                        path_parts,
                        data,
                        errors,
                        remaining_nodes,
                    );
                } else if schema.get("additionalProperties") == Some(&Value::Bool(false)) {
                    errors.push(diagnostic(
                        "invalid-shape",
                        path_parts.clone(),
                        "Unknown field.",
                        Some(data),
                    ));
                } else if let Some(additional) = schema
                    .get("additionalProperties")
                    .filter(|value| value.is_object())
                {
                    validate_shape(
                        child,
                        additional,
                        root,
                        path_parts,
                        data,
                        errors,
                        remaining_nodes,
                    );
                }
                path_parts.pop();
                if errors.len() > DIAGNOSTIC_LIMIT
                    || errors
                        .last()
                        .is_some_and(|item| item.code == "resource-limit")
                {
                    break;
                }
            }
        }
        _ => {}
    }
}

fn type_matches(value: &Node, expected: &str) -> bool {
    match expected {
        "null" => matches!(value, Node::Null),
        "boolean" => matches!(value, Node::Bool(_)),
        "number" => matches!(value, Node::Number(_)),
        "integer" => matches!(value, Node::Number(number) if number.fract() == 0.0),
        "string" => matches!(value, Node::String(_)),
        "array" => matches!(value, Node::Array(_)),
        "object" => matches!(value, Node::Object(_)),
        _ => false,
    }
}

fn node_matches_json(node: &Node, expected: &Value) -> bool {
    match (node, expected) {
        (Node::Null, Value::Null) => true,
        (Node::Bool(left), Value::Bool(right)) => left == right,
        (Node::Number(left), Value::Number(right)) => right.as_f64() == Some(*left),
        (Node::String(left), Value::String(right)) => utf16_eq(left, right),
        _ => false,
    }
}

fn utf16_eq(left: &[u16], right: &str) -> bool {
    left.iter().copied().eq(right.encode_utf16())
}

fn key(parts: &[&[u16]]) -> Vec<u16> {
    let length = parts
        .iter()
        .map(|part| std::mem::size_of::<u32>() + part.len())
        .sum();
    let mut result = Vec::with_capacity(length);
    for part in parts {
        result.extend_from_slice(&(part.len() as u32).to_le_bytes().map(u16::from));
        result.extend_from_slice(part);
    }
    result
}

fn rows<'a>(data: &'a Node, name: &str) -> &'a [Node] {
    data.get(name).and_then(Node::array).unwrap_or(&[])
}

fn ordinal(value: usize) -> u32 {
    u32::try_from(value).expect("qualified ordinal exceeds u32")
}

fn adjacency_from_rows(rows: &[Vec<usize>]) -> Adjacency {
    let mut offsets = Vec::with_capacity(rows.len() + 1);
    let mut ordinals = Vec::new();
    offsets.push(0);
    for row in rows {
        ordinals.extend(row.iter().copied().map(ordinal));
        offsets.push(ordinal(ordinals.len()));
    }
    Adjacency { offsets, ordinals }
}

fn text<'a>(node: &'a Node, name: &str) -> Option<&'a [u16]> {
    node.get(name).and_then(Node::string)
}

fn resolve_index(
    index: &ProfiledHashMap<Vec<u16>, usize, RandomState>,
    identity: Vec<u16>,
    parts: &[PathPart<'_>],
    data: &Node,
    errors: &mut Vec<Diagnostic>,
) -> Option<usize> {
    match index.get(&identity).copied() {
        Some(ordinal) => Some(ordinal),
        None => {
            errors.push(diagnostic(
                "unresolved-reference",
                path(parts),
                "Reference does not resolve in its namespace.",
                Some(data),
            ));
            None
        }
    }
}

fn validate_unique_strings(
    values: &[Node],
    base: &[PathPart<'_>],
    data: &Node,
    errors: &mut Vec<Diagnostic>,
) {
    let mut seen = HashSet::new();
    for (index, value) in values.iter().enumerate() {
        let identity = value.string().unwrap_or(&[]).to_vec();
        if !seen.insert(identity) {
            let mut target = path(base);
            target.push(number(index));
            errors.push(diagnostic(
                "duplicate-id",
                target,
                "Reference array must be unique.",
                Some(data),
            ));
        }
    }
}

fn validate_source_refs(
    values: &[Node],
    base: &[PathPart<'_>],
    sources: &ProfiledHashMap<Vec<u16>, usize, RandomState>,
    data: &Node,
    errors: &mut Vec<Diagnostic>,
) {
    validate_unique_strings(values, base, data, errors);
    for (index, value) in values.iter().enumerate() {
        let mut target = path(base);
        target.push(number(index));
        if !sources.contains_key(value.string().unwrap_or(&[])) {
            errors.push(diagnostic(
                "unresolved-reference",
                target,
                "Reference does not resolve in its namespace.",
                Some(data),
            ));
        }
    }
}

fn validate_semantics(data: &Node, errors: &mut Vec<Diagnostic>) -> SemanticIndexes {
    type Index = ProfiledHashMap<Vec<u16>, usize, RandomState>;
    let mut make_index =
        |collection: &str, key_of: &dyn Fn(&Node) -> Vec<u16>, field: &str| -> Index {
            let mut index = ProfiledHashMap::with_hasher(RandomState::new());
            for (ordinal, row) in rows(data, collection).iter().enumerate() {
                let identity = key_of(row);
                match index.entry(identity) {
                    ProfiledEntry::Vacant(entry) => {
                        entry.insert(ordinal);
                    }
                    ProfiledEntry::Occupied(_) => errors.push(diagnostic(
                        "duplicate-id",
                        path(&[
                            PathPart::Key(collection),
                            PathPart::Index(ordinal),
                            PathPart::Key(field),
                        ]),
                        "Duplicate identifier in its namespace.",
                        Some(data),
                    )),
                }
            }
            index
        };
    let id = |row: &Node| text(row, "id").unwrap_or(&[]).to_vec();
    let assemblies = make_index("assemblies", &id, "id");
    let sequences = make_index(
        "sequences",
        &|row| {
            key(&[
                text(row, "assemblyId").unwrap_or(&[]),
                text(row, "id").unwrap_or(&[]),
            ])
        },
        "id",
    );
    let annotations = make_index("annotationSets", &id, "id");
    let features = make_index(
        "features",
        &|row| {
            key(&[
                text(row, "annotationSetId").unwrap_or(&[]),
                text(row, "id").unwrap_or(&[]),
            ])
        },
        "id",
    );
    let pairs = make_index("anchorPairs", &id, "id");
    let observations = make_index("observations", &id, "id");
    let blocks = make_index("blocks", &id, "id");
    let sources = make_index("sources", &id, "id");
    let groups = make_index(
        "sourceGroups",
        &|row| {
            key(&[
                text(row, "sourceId").unwrap_or(&[]),
                text(row, "id").unwrap_or(&[]),
            ])
        },
        "id",
    );
    let _mappings = make_index("sourceMappings", &id, "id");
    let definitions = make_index("scoreDefinitions", &id, "id");
    let _memberships = make_index(
        "memberships",
        &|row| {
            key(&[
                text(row, "blockId").unwrap_or(&[]),
                text(row, "pairId").unwrap_or(&[]),
            ])
        },
        "pairId",
    );

    for (index, row) in rows(data, "sequences").iter().enumerate() {
        resolve_index(
            &assemblies,
            text(row, "assemblyId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("sequences"),
                PathPart::Index(index),
                PathPart::Key("assemblyId"),
            ],
            data,
            errors,
        );
    }
    for (index, row) in rows(data, "annotationSets").iter().enumerate() {
        resolve_index(
            &assemblies,
            text(row, "assemblyId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("annotationSets"),
                PathPart::Index(index),
                PathPart::Key("assemblyId"),
            ],
            data,
            errors,
        );
    }

    let comparison = data.get("comparison").unwrap();
    for side in ["query", "subject"] {
        let role = comparison.get(side).unwrap();
        validate_unique_strings(
            role.get("sequenceIds").and_then(Node::array).unwrap_or(&[]),
            &[
                PathPart::Key("comparison"),
                PathPart::Key(side),
                PathPart::Key("sequenceIds"),
            ],
            data,
            errors,
        );
        resolve_index(
            &assemblies,
            text(role, "assemblyId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("comparison"),
                PathPart::Key(side),
                PathPart::Key("assemblyId"),
            ],
            data,
            errors,
        );
        let annotation = resolve_index(
            &annotations,
            text(role, "annotationSetId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("comparison"),
                PathPart::Key(side),
                PathPart::Key("annotationSetId"),
            ],
            data,
            errors,
        );
        if annotation.is_some_and(|ordinal| {
            text(&rows(data, "annotationSets")[ordinal], "assemblyId") != text(role, "assemblyId")
        }) {
            errors.push(diagnostic(
                "role-mismatch",
                path(&[
                    PathPart::Key("comparison"),
                    PathPart::Key(side),
                    PathPart::Key("annotationSetId"),
                ]),
                "Role annotation belongs to another assembly.",
                Some(data),
            ));
        }
        for (index, sequence) in role
            .get("sequenceIds")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            resolve_index(
                &sequences,
                key(&[
                    text(role, "assemblyId").unwrap_or(&[]),
                    sequence.string().unwrap_or(&[]),
                ]),
                &[
                    PathPart::Key("comparison"),
                    PathPart::Key(side),
                    PathPart::Key("sequenceIds"),
                    PathPart::Index(index),
                ],
                data,
                errors,
            );
        }
    }

    for (index, feature) in rows(data, "features").iter().enumerate() {
        let annotation = resolve_index(
            &annotations,
            text(feature, "annotationSetId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("features"),
                PathPart::Index(index),
                PathPart::Key("annotationSetId"),
            ],
            data,
            errors,
        );
        validate_interval(
            data,
            feature,
            &sequences,
            path(&[PathPart::Key("features"), PathPart::Index(index)]),
            errors,
        );
        if annotation.is_some_and(|ordinal| {
            text(&rows(data, "annotationSets")[ordinal], "assemblyId")
                != feature
                    .get("sequence")
                    .and_then(|sequence| text(sequence, "assemblyId"))
        }) {
            errors.push(diagnostic(
                "role-mismatch",
                path(&[
                    PathPart::Key("features"),
                    PathPart::Index(index),
                    PathPart::Key("sequence"),
                    PathPart::Key("assemblyId"),
                ]),
                "Feature assembly differs from annotation.",
                Some(data),
            ));
        }
        for side in ["query", "subject"] {
            let role = comparison.get(side).unwrap();
            let sequence = feature.get("sequence").unwrap();
            if text(role, "annotationSetId") == text(feature, "annotationSetId")
                && (text(role, "assemblyId") != text(sequence, "assemblyId")
                    || !role
                        .get("sequenceIds")
                        .and_then(Node::array)
                        .unwrap_or(&[])
                        .iter()
                        .any(|value| value.string() == text(sequence, "sequenceId")))
            {
                errors.push(diagnostic(
                    "role-mismatch",
                    path(&[
                        PathPart::Key("features"),
                        PathPart::Index(index),
                        PathPart::Key("sequence"),
                    ]),
                    "Feature sequence is absent from its role.",
                    Some(data),
                ));
            }
        }
    }

    for (index, block) in rows(data, "blocks").iter().enumerate() {
        validate_source_refs(
            block.get("sourceIds").and_then(Node::array).unwrap_or(&[]),
            &[
                PathPart::Key("blocks"),
                PathPart::Index(index),
                PathPart::Key("sourceIds"),
            ],
            &sources,
            data,
            errors,
        );
        for (metric_index, metric) in block
            .get("metrics")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            validate_source_refs(
                metric.get("sourceIds").and_then(Node::array).unwrap_or(&[]),
                &[
                    PathPart::Key("blocks"),
                    PathPart::Index(index),
                    PathPart::Key("metrics"),
                    PathPart::Index(metric_index),
                    PathPart::Key("sourceIds"),
                ],
                &sources,
                data,
                errors,
            );
        }
        for side in ["query", "subject"] {
            validate_interval(
                data,
                block.get(side).unwrap(),
                &sequences,
                path(&[
                    PathPart::Key("blocks"),
                    PathPart::Index(index),
                    PathPart::Key(side),
                ]),
                errors,
            );
            let role = comparison.get(side).unwrap();
            let sequence = block.get(side).unwrap().get("sequence").unwrap();
            if text(sequence, "assemblyId") != text(role, "assemblyId")
                || !role
                    .get("sequenceIds")
                    .and_then(Node::array)
                    .unwrap_or(&[])
                    .iter()
                    .any(|value| value.string() == text(sequence, "sequenceId"))
            {
                errors.push(diagnostic(
                    "role-mismatch",
                    path(&[
                        PathPart::Key("blocks"),
                        PathPart::Index(index),
                        PathPart::Key(side),
                        PathPart::Key("sequence"),
                    ]),
                    "Block sequence is absent from its role.",
                    Some(data),
                ));
            }
        }
    }

    let mut endpoints = HashSet::new();
    for (index, pair) in rows(data, "anchorPairs").iter().enumerate() {
        let query = pair.get("query").unwrap();
        let subject = pair.get("subject").unwrap();
        let endpoint = key(&[
            text(query, "annotationSetId").unwrap_or(&[]),
            text(query, "featureId").unwrap_or(&[]),
            text(subject, "annotationSetId").unwrap_or(&[]),
            text(subject, "featureId").unwrap_or(&[]),
        ]);
        if !endpoints.insert(endpoint) {
            errors.push(diagnostic(
                "duplicate-pair",
                path(&[PathPart::Key("anchorPairs"), PathPart::Index(index)]),
                "Duplicate ordered qualified endpoints.",
                Some(data),
            ));
        }
        for side in ["query", "subject"] {
            let endpoint = pair.get(side).unwrap();
            resolve_index(
                &features,
                key(&[
                    text(endpoint, "annotationSetId").unwrap_or(&[]),
                    text(endpoint, "featureId").unwrap_or(&[]),
                ]),
                &[
                    PathPart::Key("anchorPairs"),
                    PathPart::Index(index),
                    PathPart::Key(side),
                ],
                data,
                errors,
            );
            if text(endpoint, "annotationSetId")
                != comparison
                    .get(side)
                    .and_then(|role| text(role, "annotationSetId"))
            {
                errors.push(diagnostic(
                    "role-mismatch",
                    path(&[
                        PathPart::Key("anchorPairs"),
                        PathPart::Index(index),
                        PathPart::Key(side),
                        PathPart::Key("annotationSetId"),
                    ]),
                    "Pair endpoint differs from role annotation.",
                    Some(data),
                ));
            }
        }
    }

    for (index, group) in rows(data, "sourceGroups").iter().enumerate() {
        resolve_index(
            &sources,
            text(group, "sourceId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("sourceGroups"),
                PathPart::Index(index),
                PathPart::Key("sourceId"),
            ],
            data,
            errors,
        );
    }
    for (index, observation) in rows(data, "observations").iter().enumerate() {
        resolve_index(
            &pairs,
            text(observation, "pairId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("observations"),
                PathPart::Index(index),
                PathPart::Key("pairId"),
            ],
            data,
            errors,
        );
        resolve_index(
            &sources,
            text(observation, "sourceId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("observations"),
                PathPart::Index(index),
                PathPart::Key("sourceId"),
            ],
            data,
            errors,
        );
        if let Some(group) = observation
            .get("sourceGroup")
            .filter(|value| !matches!(value, Node::Null))
        {
            resolve_index(
                &groups,
                key(&[
                    text(group, "sourceId").unwrap_or(&[]),
                    text(group, "groupId").unwrap_or(&[]),
                ]),
                &[
                    PathPart::Key("observations"),
                    PathPart::Index(index),
                    PathPart::Key("sourceGroup"),
                ],
                data,
                errors,
            );
            if text(group, "sourceId") != text(observation, "sourceId") {
                errors.push(diagnostic(
                    "invalid-membership",
                    path(&[
                        PathPart::Key("observations"),
                        PathPart::Index(index),
                        PathPart::Key("sourceGroup"),
                        PathPart::Key("sourceId"),
                    ]),
                    "Group belongs to another source.",
                    Some(data),
                ));
            }
        }
        for (score_index, score) in observation
            .get("scores")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            if let Some(definition) = score.get("definitionId").and_then(Node::string) {
                resolve_index(
                    &definitions,
                    definition.to_vec(),
                    &[
                        PathPart::Key("observations"),
                        PathPart::Index(index),
                        PathPart::Key("scores"),
                        PathPart::Index(score_index),
                        PathPart::Key("definitionId"),
                    ],
                    data,
                    errors,
                );
            }
            if !matches!(score.get("numericValue"), Some(Node::Null))
                && matches!(score.get("definitionId"), Some(Node::Null))
            {
                errors.push(diagnostic(
                    "invalid-score",
                    path(&[
                        PathPart::Key("observations"),
                        PathPart::Index(index),
                        PathPart::Key("scores"),
                        PathPart::Index(score_index),
                        PathPart::Key("definitionId"),
                    ]),
                    "Numeric interpretation requires a known definition.",
                    Some(data),
                ));
            }
        }
    }

    validate_source_refs(
        data.get("provenance")
            .and_then(|value| value.get("sourceIds"))
            .and_then(Node::array)
            .unwrap_or(&[]),
        &[PathPart::Key("provenance"), PathPart::Key("sourceIds")],
        &sources,
        data,
        errors,
    );
    for (index, transformation) in data
        .get("provenance")
        .and_then(|value| value.get("transformations"))
        .and_then(Node::array)
        .unwrap_or(&[])
        .iter()
        .enumerate()
    {
        validate_source_refs(
            transformation
                .get("inputSourceIds")
                .and_then(Node::array)
                .unwrap_or(&[]),
            &[
                PathPart::Key("provenance"),
                PathPart::Key("transformations"),
                PathPart::Index(index),
                PathPart::Key("inputSourceIds"),
            ],
            &sources,
            data,
            errors,
        );
    }

    for (index, mapping) in rows(data, "sourceMappings").iter().enumerate() {
        validate_unique_strings(
            mapping.get("blockIds").and_then(Node::array).unwrap_or(&[]),
            &[
                PathPart::Key("sourceMappings"),
                PathPart::Index(index),
                PathPart::Key("blockIds"),
            ],
            data,
            errors,
        );
        validate_unique_strings(
            mapping
                .get("basis")
                .and_then(|value| value.get("observationIds"))
                .and_then(Node::array)
                .unwrap_or(&[]),
            &[
                PathPart::Key("sourceMappings"),
                PathPart::Index(index),
                PathPart::Key("basis"),
                PathPart::Key("observationIds"),
            ],
            data,
            errors,
        );
        let group = mapping.get("sourceGroup").unwrap();
        let group_identity = key(&[
            text(group, "sourceId").unwrap_or(&[]),
            text(group, "groupId").unwrap_or(&[]),
        ]);
        resolve_index(
            &groups,
            group_identity.clone(),
            &[
                PathPart::Key("sourceMappings"),
                PathPart::Index(index),
                PathPart::Key("sourceGroup"),
            ],
            data,
            errors,
        );
        for (block_index, block_id) in mapping
            .get("blockIds")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            resolve_index(
                &blocks,
                block_id.string().unwrap_or(&[]).to_vec(),
                &[
                    PathPart::Key("sourceMappings"),
                    PathPart::Index(index),
                    PathPart::Key("blockIds"),
                    PathPart::Index(block_index),
                ],
                data,
                errors,
            );
        }
        for (observation_index, observation_id) in mapping
            .get("basis")
            .and_then(|value| value.get("observationIds"))
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            if let Some(observation_ordinal) = resolve_index(
                &observations,
                observation_id.string().unwrap_or(&[]).to_vec(),
                &[
                    PathPart::Key("sourceMappings"),
                    PathPart::Index(index),
                    PathPart::Key("basis"),
                    PathPart::Key("observationIds"),
                    PathPart::Index(observation_index),
                ],
                data,
                errors,
            ) {
                let observation = &rows(data, "observations")[observation_ordinal];
                if text(observation, "sourceId") == text(group, "sourceId")
                    && observation
                        .get("sourceGroup")
                        .filter(|value| !matches!(value, Node::Null))
                        .is_none_or(|source_group| {
                            key(&[
                                text(source_group, "sourceId").unwrap_or(&[]),
                                text(source_group, "groupId").unwrap_or(&[]),
                            ]) != group_identity
                        })
                {
                    errors.push(diagnostic(
                        "invalid-mapping",
                        path(&[
                            PathPart::Key("sourceMappings"),
                            PathPart::Index(index),
                            PathPart::Key("basis"),
                            PathPart::Key("observationIds"),
                            PathPart::Index(observation_index),
                        ]),
                        "Evidence from mapped source belongs to another group.",
                        Some(data),
                    ));
                }
            }
        }
        let basis = mapping.get("basis").unwrap();
        if basis
            .get("kind")
            .and_then(Node::string)
            .is_some_and(|value| utf16_eq(value, "shared-pairs"))
        {
            let group = mapping.get("sourceGroup").unwrap();
            let source_id = text(group, "sourceId").unwrap();
            let group_id = text(group, "groupId").unwrap();
            let mut local = HashSet::new();
            let mut remote = HashSet::new();
            for observation_id in basis
                .get("observationIds")
                .and_then(Node::array)
                .unwrap_or(&[])
            {
                let Some(observation_ordinal) =
                    observations.get(observation_id.string().unwrap_or(&[]))
                else {
                    continue;
                };
                let observation = &rows(data, "observations")[*observation_ordinal];
                let pair = text(observation, "pairId").unwrap().to_vec();
                let same_group = observation
                    .get("sourceGroup")
                    .filter(|value| !matches!(value, Node::Null))
                    .is_some_and(|group| {
                        text(group, "sourceId") == Some(source_id)
                            && text(group, "groupId") == Some(group_id)
                    });
                if same_group {
                    local.insert(pair);
                } else if text(observation, "sourceId") != Some(source_id) {
                    remote.insert(pair);
                }
            }
            if local.is_empty() || remote.is_empty() || local != remote {
                errors.push(diagnostic(
                    "invalid-mapping",
                    path(&[
                        PathPart::Key("sourceMappings"),
                        PathPart::Index(index),
                        PathPart::Key("basis"),
                        PathPart::Key("observationIds"),
                    ]),
                    "Shared-pairs evidence must match across distinct sources.",
                    Some(data),
                ));
            }
        }
    }

    let mut mapped: HashMap<Vec<u16>, HashSet<Vec<u16>>> = HashMap::new();
    for mapping in rows(data, "sourceMappings") {
        let group = mapping.get("sourceGroup").unwrap();
        let targets = mapped
            .entry(key(&[
                text(group, "sourceId").unwrap_or(&[]),
                text(group, "groupId").unwrap_or(&[]),
            ]))
            .or_default();
        for block_id in mapping.get("blockIds").and_then(Node::array).unwrap_or(&[]) {
            targets.insert(block_id.string().unwrap_or(&[]).to_vec());
        }
    }

    for (index, membership) in rows(data, "memberships").iter().enumerate() {
        validate_unique_strings(
            membership
                .get("observationIds")
                .and_then(Node::array)
                .unwrap_or(&[]),
            &[
                PathPart::Key("memberships"),
                PathPart::Index(index),
                PathPart::Key("observationIds"),
            ],
            data,
            errors,
        );
        let block = resolve_index(
            &blocks,
            text(membership, "blockId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("memberships"),
                PathPart::Index(index),
                PathPart::Key("blockId"),
            ],
            data,
            errors,
        );
        let pair = resolve_index(
            &pairs,
            text(membership, "pairId").unwrap_or(&[]).to_vec(),
            &[
                PathPart::Key("memberships"),
                PathPart::Index(index),
                PathPart::Key("pairId"),
            ],
            data,
            errors,
        );
        if block.is_some_and(|ordinal| {
            rows(data, "blocks")[ordinal]
                .get("membershipCoverage")
                .and_then(Node::string)
                .is_some_and(|coverage| utf16_eq(coverage, "unavailable"))
        }) {
            errors.push(diagnostic(
                "invalid-membership",
                path(&[
                    PathPart::Key("memberships"),
                    PathPart::Index(index),
                    PathPart::Key("blockId"),
                ]),
                "Unavailable coverage forbids membership.",
                Some(data),
            ));
        }
        if let (Some(block), Some(pair)) = (block, pair) {
            let block = &rows(data, "blocks")[block];
            let pair = &rows(data, "anchorPairs")[pair];
            for side in ["query", "subject"] {
                if let Some(feature) = features
                    .get(&key(&[
                        text(pair.get(side).unwrap(), "annotationSetId").unwrap_or(&[]),
                        text(pair.get(side).unwrap(), "featureId").unwrap_or(&[]),
                    ]))
                    .map(|ordinal| &rows(data, "features")[*ordinal])
                {
                    let feature_sequence = feature.get("sequence").unwrap();
                    let block_sequence = block.get(side).unwrap().get("sequence").unwrap();
                    if text(feature_sequence, "assemblyId") != text(block_sequence, "assemblyId")
                        || text(feature_sequence, "sequenceId")
                            != text(block_sequence, "sequenceId")
                    {
                        errors.push(diagnostic(
                            "invalid-membership",
                            path(&[
                                PathPart::Key("memberships"),
                                PathPart::Index(index),
                                PathPart::Key("pairId"),
                            ]),
                            "Member endpoint lies on another sequence.",
                            Some(data),
                        ));
                    }
                }
            }
        }
        for (observation_index, observation) in membership
            .get("observationIds")
            .and_then(Node::array)
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            let resolved = resolve_index(
                &observations,
                observation.string().unwrap_or(&[]).to_vec(),
                &[
                    PathPart::Key("memberships"),
                    PathPart::Index(index),
                    PathPart::Key("observationIds"),
                    PathPart::Index(observation_index),
                ],
                data,
                errors,
            );
            if let Some(ordinal) = resolved {
                let observation_row = &rows(data, "observations")[ordinal];
                if text(observation_row, "pairId") != text(membership, "pairId") {
                    errors.push(diagnostic(
                        "invalid-membership",
                        path(&[
                            PathPart::Key("memberships"),
                            PathPart::Index(index),
                            PathPart::Key("observationIds"),
                            PathPart::Index(observation_index),
                        ]),
                        "Observation describes another pair.",
                        Some(data),
                    ));
                }
                if let Some(source_group) = observation_row
                    .get("sourceGroup")
                    .filter(|value| !matches!(value, Node::Null))
                {
                    let identity = key(&[
                        text(source_group, "sourceId").unwrap_or(&[]),
                        text(source_group, "groupId").unwrap_or(&[]),
                    ]);
                    if !mapped.get(&identity).is_some_and(|targets| {
                        targets.contains(text(membership, "blockId").unwrap_or(&[]))
                    }) {
                        errors.push(diagnostic(
                            "invalid-membership",
                            path(&[
                                PathPart::Key("memberships"),
                                PathPart::Index(index),
                                PathPart::Key("observationIds"),
                                PathPart::Index(observation_index),
                            ]),
                            "Grouped membership requires explicit mapping.",
                            Some(data),
                        ));
                    }
                }
            }
        }
    }

    SemanticIndexes {
        feature_index: features,
        block_index: blocks,
        pair_index: pairs,
        observation_index: observations,
    }
}

fn validate_interval(
    data: &Node,
    interval: &Node,
    sequences: &ProfiledHashMap<Vec<u16>, usize, RandomState>,
    base_path: Vec<Node>,
    errors: &mut Vec<Diagnostic>,
) {
    let sequence = interval.get("sequence").unwrap();
    let identity = key(&[
        text(sequence, "assemblyId").unwrap_or(&[]),
        text(sequence, "sequenceId").unwrap_or(&[]),
    ]);
    let sequence_ordinal = sequences.get(&identity).copied();
    if sequence_ordinal.is_none() {
        let mut target = base_path.clone();
        target.push(string("sequence"));
        errors.push(diagnostic(
            "unresolved-reference",
            target,
            "Reference does not resolve in its namespace.",
            Some(data),
        ));
    }
    let start = interval.get("start").and_then(Node::number).unwrap_or(0.0);
    let end = interval.get("end").and_then(Node::number).unwrap_or(0.0);
    if start >= end {
        let mut target = base_path.clone();
        target.push(string("end"));
        errors.push(diagnostic(
            "invalid-interval",
            target,
            "Half-open spans require start < end.",
            Some(data),
        ));
    }
    if let Some(sequence) = sequence_ordinal.map(|ordinal| &rows(data, "sequences")[ordinal])
        && let Some(length) = sequence.get("length").and_then(Node::number)
    {
        for (field, bound) in [("start", start), ("end", end)] {
            if bound > length {
                let mut target = base_path.clone();
                target.push(string(field));
                errors.push(diagnostic(
                    "out-of-bounds",
                    target,
                    "Coordinate exceeds known sequence length.",
                    Some(data),
                ));
            }
        }
    }
}

fn encode_node_response(node: &Node) -> Vec<u8> {
    if check_expanded_node_limit(node, NODE_LIMIT).is_err() {
        return encode_failure(vec![diagnostic(
            "resource-limit",
            vec![],
            "Output exceeds the explicit node/depth limit.",
            None,
        )]);
    }
    let mut remaining_nodes = NODE_LIMIT;
    let detached = match detach_output(node, &mut remaining_nodes) {
        Ok(value) => value,
        Err(()) => {
            return encode_failure(vec![diagnostic(
                "resource-limit",
                vec![],
                "Output exceeds the explicit node/depth limit.",
                None,
            )]);
        }
    };
    let response = object_units(vec![
        property("ok", Node::Bool(true)),
        property("value", detached),
        property("diagnostics", array(vec![])),
    ]);
    encode_wire(&response)
}

fn detach_output(node: &Node, remaining_nodes: &mut u64) -> Result<Node, ()> {
    if *remaining_nodes == 0 {
        return Err(());
    }
    *remaining_nodes -= 1;
    match node {
        Node::Null => Ok(Node::Null),
        Node::Bool(value) => Ok(Node::Bool(*value)),
        Node::Number(value) => Ok(Node::Number(*value)),
        Node::String(value) => Ok(Node::String(value.clone())),
        Node::Array(values) => {
            let mut detached = Vec::with_capacity(values.len());
            for value in values.iter() {
                detached.push(detach_output(value, remaining_nodes)?);
            }
            Ok(array(detached))
        }
        Node::Object(entries) => {
            let mut detached = Vec::with_capacity(entries.len());
            for (key, value) in entries.iter() {
                detached.push((key.clone(), detach_output(value, remaining_nodes)?));
            }
            Ok(object_units(detached))
        }
    }
}

fn encode_wire(node: &Node) -> Vec<u8> {
    let mut output = Vec::with_capacity(encoded_wire_len(node));
    let mut references = HashMap::new();
    write_wire(node, &mut output, &mut references);
    output
}

fn encoded_wire_len(node: &Node) -> usize {
    let mut references = HashSet::new();
    encoded_wire_len_with_references(node, &mut references)
}

fn canonical_owned_bytes(node: &Node) -> usize {
    let mut references = HashSet::new();
    std::mem::size_of::<Node>() + canonical_dynamic_bytes(node, &mut references)
}

fn hash_map_key_bytes(index: &ProfiledHashMap<Vec<u16>, usize, RandomState>) -> usize {
    index
        .keys()
        .map(|key| key.capacity() * std::mem::size_of::<u16>())
        .sum()
}

fn canonical_dynamic_bytes(node: &Node, references: &mut HashSet<usize>) -> usize {
    match node {
        Node::Null | Node::Bool(_) | Node::Number(_) => 0,
        Node::String(value) => value.capacity() * std::mem::size_of::<u16>(),
        Node::Array(values) => {
            let identity = Rc::as_ptr(values) as usize;
            if !references.insert(identity) {
                return 0;
            }
            values.capacity() * std::mem::size_of::<Node>()
                + values
                    .iter()
                    .map(|value| canonical_dynamic_bytes(value, references))
                    .sum::<usize>()
        }
        Node::Object(entries) => {
            let identity = Rc::as_ptr(entries) as usize;
            if !references.insert(identity) {
                return 0;
            }
            entries.capacity() * std::mem::size_of::<(ObjectKey, Node)>()
                + entries
                    .iter()
                    .map(|(key, value)| {
                        let identity = Rc::as_ptr(key) as *const u16 as usize;
                        let key_bytes = if references.insert(identity) {
                            key.len() * std::mem::size_of::<u16>()
                        } else {
                            0
                        };
                        key_bytes + canonical_dynamic_bytes(value, references)
                    })
                    .sum::<usize>()
        }
    }
}

fn encoded_wire_len_with_references(node: &Node, references: &mut HashSet<usize>) -> usize {
    match node {
        Node::Null | Node::Bool(_) => 1,
        Node::Number(_) => 9,
        Node::String(value) => 5 + value.len() * 2,
        Node::Array(values) => {
            let identity = Rc::as_ptr(values) as usize;
            if !references.insert(identity) {
                return 5;
            }
            5 + values
                .iter()
                .map(|value| encoded_wire_len_with_references(value, references))
                .sum::<usize>()
        }
        Node::Object(entries) => {
            let identity = Rc::as_ptr(entries) as usize;
            if !references.insert(identity) {
                return 5;
            }
            5 + entries
                .iter()
                .map(|(key, value)| {
                    4 + key.len() * 2 + encoded_wire_len_with_references(value, references)
                })
                .sum::<usize>()
        }
    }
}

fn write_wire(node: &Node, output: &mut Vec<u8>, references: &mut HashMap<usize, u32>) {
    match node {
        Node::Null => output.push(0),
        Node::Bool(false) => output.push(1),
        Node::Bool(true) => output.push(2),
        Node::Number(value) => {
            output.push(3);
            output.extend_from_slice(&value.to_le_bytes());
        }
        Node::String(value) => {
            output.push(4);
            write_wire_string(value, output);
        }
        Node::Array(values) => {
            let identity = Rc::as_ptr(values) as usize;
            if let Some(reference) = references.get(&identity) {
                output.push(7);
                output.extend_from_slice(&reference.to_le_bytes());
                return;
            }
            references.insert(identity, ordinal(references.len()));
            output.push(5);
            output.extend_from_slice(&(values.len() as u32).to_le_bytes());
            for value in values.iter() {
                write_wire(value, output, references);
            }
        }
        Node::Object(entries) => {
            let identity = Rc::as_ptr(entries) as usize;
            if let Some(reference) = references.get(&identity) {
                output.push(7);
                output.extend_from_slice(&reference.to_le_bytes());
                return;
            }
            references.insert(identity, ordinal(references.len()));
            output.push(6);
            output.extend_from_slice(&(entries.len() as u32).to_le_bytes());
            for (key, value) in entries.iter() {
                write_wire_string(key, output);
                write_wire(value, output, references);
            }
        }
    }
}

fn write_wire_string(value: &[u16], output: &mut Vec<u8>) {
    output.extend_from_slice(&(value.len() as u32).to_le_bytes());
    for unit in value {
        output.extend_from_slice(&unit.to_le_bytes());
    }
}

fn fingerprint(node: &Node) -> Result<String, Diagnostic> {
    if check_expanded_node_limit(node, NODE_LIMIT).is_err() {
        return Err(diagnostic(
            "resource-limit",
            vec![],
            "Input exceeds the explicit node/depth limit.",
            None,
        ));
    }
    let mut digest = Sha256::new();
    let mut remaining_nodes = NODE_LIMIT;
    canonical(node, &mut digest, &mut remaining_nodes).map_err(|()| {
        diagnostic(
            "resource-limit",
            vec![],
            "Input exceeds the explicit node/depth limit.",
            None,
        )
    })?;
    Ok(format!("{digest:x}", digest = digest.finalize()))
}

fn canonical(node: &Node, output: &mut Sha256, remaining_nodes: &mut u64) -> Result<(), ()> {
    if *remaining_nodes == 0 {
        return Err(());
    }
    *remaining_nodes -= 1;
    match node {
        Node::Null => output.update(b"null"),
        Node::Bool(false) => output.update(b"false"),
        Node::Bool(true) => output.update(b"true"),
        Node::Number(value) => {
            if *value == 0.0 {
                output.update(b"0");
            } else {
                write_ecmascript_number(*value, output);
            }
        }
        Node::String(value) => write_string(value, output),
        Node::Array(values) => {
            output.update(b"[");
            for (index, value) in values.iter().enumerate() {
                if index > 0 {
                    output.update(b",");
                }
                canonical(value, output, remaining_nodes)?;
            }
            output.update(b"]");
        }
        Node::Object(entries) => {
            output.update(b"{");
            let mut sorted: Vec<_> = entries.iter().collect();
            sorted.sort_by(|left, right| left.0.cmp(&right.0));
            for (index, (key, value)) in sorted.iter().enumerate() {
                if index > 0 {
                    output.update(b",");
                }
                write_string(key, output);
                output.update(b":");
                canonical(value, output, remaining_nodes)?;
            }
            output.update(b"}");
        }
    }
    Ok(())
}

fn write_ecmascript_number(value: f64, output: &mut Sha256) {
    let mut buffer = ryu::Buffer::new();
    let raw = buffer.format(value);
    let (negative, unsigned) = raw
        .strip_prefix('-')
        .map_or((false, raw), |unsigned| (true, unsigned));
    let (mantissa, explicit_exponent) = unsigned
        .split_once(['e', 'E'])
        .map_or((unsigned, 0_i32), |(mantissa, exponent)| {
            (mantissa, exponent.parse::<i32>().expect("ryu exponent"))
        });
    let decimal = mantissa.find('.').unwrap_or(mantissa.len());
    let mut digits = mantissa
        .bytes()
        .filter(|byte| *byte != b'.')
        .collect::<Vec<_>>();
    let decimal_exponent = explicit_exponent + decimal as i32 - 1;
    while digits.len() > 1 && digits.last() == Some(&b'0') {
        digits.pop();
    }
    if negative {
        output.update(b"-");
    }
    if (-6..21).contains(&decimal_exponent) {
        let decimal_position = decimal_exponent + 1;
        if decimal_position <= 0 {
            output.update(b"0.");
            write_repeated_byte(output, b'0', (-decimal_position) as usize);
            output.update(&digits);
        } else if decimal_position as usize >= digits.len() {
            output.update(&digits);
            write_repeated_byte(output, b'0', decimal_position as usize - digits.len());
        } else {
            let split = decimal_position as usize;
            output.update(&digits[..split]);
            output.update(b".");
            output.update(&digits[split..]);
        }
        return;
    }
    output.update(&digits[..1]);
    if digits.len() > 1 {
        output.update(b".");
        output.update(&digits[1..]);
    }
    output.update(b"e");
    output.update(if decimal_exponent >= 0 { b"+" } else { b"-" });
    output.update(decimal_exponent.unsigned_abs().to_string().as_bytes());
}

fn write_repeated_byte(output: &mut Sha256, byte: u8, mut count: usize) {
    const ZEROES: [u8; 64] = [0; 64];
    while count > 0 {
        let length = count.min(ZEROES.len());
        if byte == 0 {
            output.update(&ZEROES[..length]);
        } else {
            let bytes = [byte; 64];
            output.update(&bytes[..length]);
        }
        count -= length;
    }
}

fn write_string(value: &[u16], output: &mut Sha256) {
    output.update(b"\"");
    let mut index = 0;
    while index < value.len() {
        let unit = value[index];
        match unit {
            0x22 => output.update(br#"\""#),
            0x5c => output.update(br#"\\"#),
            0x08 => output.update(br#"\b"#),
            0x0c => output.update(br#"\f"#),
            0x0a => output.update(br#"\n"#),
            0x0d => output.update(br#"\r"#),
            0x09 => output.update(br#"\t"#),
            0x00..=0x1f => write_escape(unit, output),
            0xd800..=0xdbff
                if index + 1 < value.len() && (0xdc00..=0xdfff).contains(&value[index + 1]) =>
            {
                let codepoint =
                    0x10000 + (((unit - 0xd800) as u32) << 10) + (value[index + 1] - 0xdc00) as u32;
                let mut bytes = [0; 4];
                output.update(
                    char::from_u32(codepoint)
                        .unwrap()
                        .encode_utf8(&mut bytes)
                        .as_bytes(),
                );
                index += 1;
            }
            0xd800..=0xdfff => write_escape(unit, output),
            _ => {
                let mut bytes = [0; 3];
                output.update(
                    char::from_u32(unit as u32)
                        .unwrap()
                        .encode_utf8(&mut bytes)
                        .as_bytes(),
                );
            }
        }
        index += 1;
    }
    output.update(b"\"");
}

fn write_escape(unit: u16, output: &mut Sha256) {
    output.update(br#"\u"#);
    let mut escaped = [0; 4];
    for (index, shift) in [12, 8, 4, 0].into_iter().enumerate() {
        escaped[index] = b"0123456789abcdef"[((unit >> shift) & 0xf) as usize];
    }
    output.update(escaped);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handle_table_never_reissues_a_retired_identity() {
        let mut table = HandleTable::default();
        let first = table.insert(0_u8).expect("first handle");
        assert_eq!(table.remove(first), Some(0));
        for value in 1..=u16::MAX as u32 + 1 {
            let handle = table.insert((value & 0xff) as u8).expect("reused handle");
            assert_ne!(handle, first);
            assert_eq!(table.remove(handle), Some((value & 0xff) as u8));
            assert!(table.get(first).is_none());
        }
    }

    #[test]
    fn response_release_requires_the_exact_live_allocation() {
        let mut allocations = ResponseAllocations::default();
        let (pointer, length) = allocations.insert(7, vec![1, 2, 3, 4]).unwrap();
        assert!(!allocations.release((pointer + 1) as *const u8, length - 1));
        assert!(allocations.has_for_stage(7));
        assert!(allocations.release(pointer as *const u8, length));
        assert!(!allocations.release(pointer as *const u8, length));
        assert!(!allocations.has_for_stage(7));
    }

    #[test]
    fn staged_discard_rolls_back_created_and_disposed_handles() {
        let prepared = Rc::new(PreparedState {
            data: Rc::new(Node::Null),
            canonical_wire_bytes: 0,
            canonical_owned_bytes: 0,
            lookup_index_key_bytes: 0,
            lookup_index_map_bytes: 0,
            canonical_graph_stats: CanonicalGraphStats::default(),
            feature_index: Rc::new(ProfiledHashMap::with_hasher(RandomState::new())),
            block_index: Rc::new(ProfiledHashMap::with_hasher(RandomState::new())),
            coordinates: Rc::new(Coordinates::default()),
            intervals: Rc::new(HashMap::new()),
            pair_query_typed: Rc::new(Vec::new()),
            pair_subject_typed: Rc::new(Vec::new()),
            observation_pairs: Rc::new(Vec::new()),
            membership_pairs: Rc::new(Vec::new()),
            pair_adjacency: Rc::new(Adjacency::default()),
            pair_observation_adjacency: Rc::new(Adjacency::default()),
            block_membership_adjacency: Rc::new(Adjacency::default()),
            membership_observation_adjacency: Rc::new(Adjacency::default()),
        });
        let mut table = HandleTable::default();
        let created = table.insert(Rc::clone(&prepared)).unwrap();
        assert!(table.remove(created).is_some());
        let disposed = table.insert(Rc::clone(&prepared)).unwrap();
        let value = table.remove(disposed).unwrap();
        assert!(table.restore(disposed, value));
        assert!(table.get(disposed).is_some());
    }

    #[test]
    fn generated_tuple_rules_enforce_prefix_items_and_max_items() {
        let valid = array(vec![string("M"), Node::Number(1.0), Node::Number(2.0)]);
        assert!(validate_named_shape(&valid, "GeometryPathCommand").is_empty());

        let wrong_prefix = array(vec![string("Z"), Node::Number(1.0), Node::Number(2.0)]);
        let diagnostics = validate_named_shape(&wrong_prefix, "GeometryPathCommand");
        assert_eq!(
            diagnostics[0].message,
            "Value does not match an allowed shape."
        );

        let too_long = array(vec![
            string("M"),
            Node::Number(1.0),
            Node::Number(2.0),
            Node::Number(3.0),
        ]);
        let diagnostics = validate_named_shape(&too_long, "GeometryPathCommand");
        assert_eq!(
            diagnostics[0].message,
            "Value does not match an allowed shape."
        );
    }

    #[test]
    fn canonical_lone_surrogate_and_negative_zero() {
        let node = object_units(vec![
            (
                Rc::from("lone".encode_utf16().collect::<Vec<_>>()),
                Node::String(vec![0xd800]),
            ),
            (
                Rc::from("z".encode_utf16().collect::<Vec<_>>()),
                Node::Number(-0.0),
            ),
        ]);
        assert_eq!(
            fingerprint(&node).ok().expect("canonical fingerprint"),
            format!("{:x}", Sha256::digest(br#"{"lone":"\ud800","z":0}"#))
        );
    }

    #[test]
    fn wire_backreference_enforces_feature_limit_and_preparation_guard() {
        let oversized_features = array(vec![Node::Null; FEATURE_LIMIT + 1]);
        let direct = object(vec![
            ("schemaVersion", string("0.1.0")),
            ("features", oversized_features.clone()),
        ]);
        let diagnostics = validate_for_preparation(&direct)
            .err()
            .expect("oversized features should be rejected");
        assert_eq!(diagnostics[0].code, "resource-limit");

        let aliased = object(vec![
            ("alias", oversized_features.clone()),
            ("features", oversized_features),
        ]);
        let bytes = encode_wire(&aliased);
        let error = decode_bytes(&bytes)
            .err()
            .expect("backreferenced features array should hit feature limit");
        assert_eq!(error.code, "resource-limit");
    }

    #[test]
    fn expanded_node_budget_rejects_diamond_dag_without_expansion() {
        let mut diamond = array(vec![Node::Number(0.0)]);
        for _ in 0..32 {
            diamond = array(vec![diamond.clone(), diamond]);
        }
        assert!(check_expanded_node_limit(&diamond, NODE_LIMIT).is_err());
        assert_eq!(
            fingerprint(&diamond).unwrap_err().code,
            "resource-limit"
        );
        let response = decode_bytes(&encode_node_response(&diamond))
            .ok()
            .expect("encoded failure response");
        assert_eq!(
            response.get("ok").and_then(|value| match value {
                Node::Bool(flag) => Some(*flag),
                _ => None,
            }),
            Some(false)
        );
        let diagnostics = validate_named_shape(&diamond, "PrepareOptionsData");
        assert_eq!(diagnostics[0].code, "resource-limit");

        let small = array(vec![Node::Number(1.0), Node::Number(2.0)]);
        let mut digest = Sha256::new();
        let mut canonical_budget = 2;
        assert!(canonical(&small, &mut digest, &mut canonical_budget).is_err());
        let mut detach_budget = 2;
        assert!(detach_output(&small, &mut detach_budget).is_err());
        let authority = authority();
        let schema = &authority["SyntenyDataset"]["$defs"]["__schema0"];
        let mut shape_errors = Vec::new();
        let mut shape_budget = 2;
        validate_shape(
            &small,
            schema,
            &authority["SyntenyDataset"],
            &mut vec![],
            &small,
            &mut shape_errors,
            &mut shape_budget,
        );
        assert_eq!(shape_errors[0].code, "resource-limit");
    }
}
