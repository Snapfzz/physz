/// Check all nonempty page ID lists against the ordered live inventory
/// before spatial pruning. Keep one cursor per page, independent of body count.
pub fn validate_ownership(expected: impl IntoIterator<Item = u32>, pages: &[&[u32]]) -> Option<()> {
    use std::cmp::Reverse;
    use std::collections::BinaryHeap;
    let mut heads = BinaryHeap::with_capacity(pages.len());
    for (page, ids) in pages.iter().enumerate() {
        heads.push(Reverse((*ids.first()?, page, 0usize)));
    }
    let mut last = 0;
    for id in expected {
        let Reverse((actual, page, index)) = heads.pop()?;
        if id <= last || actual != id {
            return None;
        }
        last = id;
        if let Some(&next) = pages[page].get(index + 1) {
            heads.push(Reverse((next, page, index + 1)));
        }
    }
    heads.is_empty().then_some(())
}

/// Verify ascending live generations and their zero-based page indices
/// in the same immutable, key-sorted directory before pruning.
pub fn validate_routing(
    expected: impl IntoIterator<Item = (u32, usize)>,
    pages: &[&[u32]],
) -> Option<()> {
    if pages.iter().any(|page| page.is_empty()) {
        return None;
    }
    let mut remaining = pages.to_vec();
    let mut last = 0;
    for (id, owner) in expected {
        let page = remaining.get_mut(owner)?;
        let (&actual, rest) = page.split_first()?;
        if id <= last || id != actual {
            return None;
        }
        *page = rest;
        last = id;
    }
    remaining.iter().all(|page| page.is_empty()).then_some(())
}

#[test]
fn routing_requires_exact_coverage() {
    assert!(validate_routing([], &[]).is_some());
    assert!(validate_routing([], &[&[]]).is_none());
    assert!(validate_routing([(1, 1)], &[&[1]]).is_none());
    assert!(validate_routing([(1, 0)], &[&[1, 2]]).is_none());
    assert!(validate_routing([(1, 0), (2, 0)], &[&[1]]).is_none());
    assert!(validate_routing([(2, 0), (1, 1)], &[&[2], &[1]]).is_none());
    assert!(validate_routing([(1, 0), (1, 1)], &[&[1], &[1]]).is_none());
    assert!(validate_routing([(0, 0)], &[&[0]]).is_none());
}

#[test]
fn ownership_precedes_spatial_pruning() {
    use super::SpherePage;
    let ball = |x| [x, 0., 0., 1.];
    let pages = [
        SpherePage::committed(7, 1, &[1, 5], &[ball(0.), ball(3.)]).unwrap(),
        SpherePage::committed(7, 2, &[2, 5], &[ball(100.), ball(103.)]).unwrap(),
    ];
    assert_eq!(SpherePage::candidates(7, &pages, 0), Some(vec![]));
    assert!(validate_ownership([1, 2, 5, 7], &[&[1, 5], &[2, 5]]).is_none());
    assert!(validate_ownership([1, 2, 5, 7], &[&[1, 5], &[2, 7]]).is_some());
    assert!(validate_ownership([1, 2, 5, 7], &[&[1, 5], &[2]]).is_none());
    assert!(validate_ownership([1, 2, 5], &[&[1, 5], &[2, 7]]).is_none());
    assert!(validate_ownership([1, 2], &[&[2, 1]]).is_none());
    assert!(validate_ownership([1, 1], &[&[1], &[1]]).is_none());
    assert!(validate_ownership([0], &[&[0]]).is_none());
    assert!(validate_ownership([], &[&[]]).is_none());
    assert!(validate_ownership([], &[]).is_some());
}

#[test]
fn million_interleaved_owners() {
    let mut pages: Vec<Vec<u32>> = (1..=256)
        .map(|first| (first..=1_000_000).step_by(256).collect())
        .collect();
    let valid = |pages: &[Vec<u32>]| {
        let ids: Vec<_> = pages.iter().map(Vec::as_slice).collect();
        validate_routing(
            (1..=1_000_000).map(|id| (id, ((id - 1) % 256) as usize)),
            &ids,
        )
        .is_some()
    };
    assert!(valid(&pages));
    *pages[63].last_mut().unwrap() = 999_999;
    assert!(!valid(&pages));
}

#[test]
fn swapped_owners_preserve_inventory() {
    let expected = [(1, 0), (2, 1), (5, 0), (7, 1)];
    let swapped: &[&[u32]] = &[&[1, 7], &[2, 5]];
    assert!(validate_ownership([1, 2, 5, 7], swapped).is_some());
    assert!(validate_routing(expected, swapped).is_none());
    assert!(validate_routing(expected, &[&[1, 5], &[2, 7]]).is_some());
}
