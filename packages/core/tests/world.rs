use physz_core::modules::{Module, StartupError, WorldModules};
use std::cell::RefCell;
use std::rc::Rc;

const MODULES: &[Module] = &[
    Module {
        id: "cloth",
        provides: &["drag"],
        requires: &["wind"],
    },
    Module {
        id: "weather",
        provides: &["wind"],
        requires: &[],
    },
];

#[test]
fn custom_consumer_uses_world_local_provider() {
    type Service = Rc<dyn Fn(i32) -> i32>;
    fn start(wind: Service) -> WorldModules<Service> {
        WorldModules::start(MODULES, |module, deps: &[&Service]| {
            let service: Service = match module.id {
                "weather" => wind.clone(),
                "cloth" => {
                    let read = Rc::clone(deps[0]);
                    Rc::new(move |tick| read(tick) * 2)
                }
                _ => return Err("unknown module"),
            };
            Ok(service)
        })
        .unwrap()
    }
    let calm = start(Rc::new(|_| 0));
    let gust = start(Rc::new(|tick| tick + 1));
    for tick in [0, 1, 3] {
        let drag = |world: &WorldModules<Service>| world.instances()[1](tick);
        assert_eq!(drag(&calm), 0);
        assert_eq!(drag(&gust), (tick + 1) * 2);
    }
}

struct Guard<'a>(&'a str, &'a RefCell<Vec<String>>);
impl Drop for Guard<'_> {
    fn drop(&mut self) {
        self.1.borrow_mut().push(self.0.to_owned());
    }
}
#[test]
fn startup_failure_releases_consumers_first() {
    let released = RefCell::new(Vec::new());
    let mut modules: Vec<_> = MODULES.iter().map(|m| Module { ..*m }).collect();
    modules.push(Module {
        id: "output",
        provides: &[],
        requires: &["drag"],
    });
    let result = WorldModules::start(&modules, |module, _| {
        if module.id == "output" {
            return Err("offline");
        }
        Ok(Guard(module.id, &released))
    });
    assert!(matches!(
        result,
        Err(StartupError::Init {
            module: "output",
            source: "offline"
        })
    ));
    assert_eq!(*released.borrow(), ["cloth", "weather"]);
}

#[test]
fn normal_drop_releases_consumers_first() {
    let released = RefCell::new(Vec::new());
    let world = WorldModules::start(MODULES, |m, _| Ok::<_, ()>(Guard(m.id, &released))).unwrap();
    drop(world);
    assert_eq!(*released.borrow(), ["cloth", "weather"]);
}
