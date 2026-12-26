use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
use std::time::{SystemTime, UNIX_EPOCH};

type Example = (String, String, usize, String, String, Vec<String>);
pub static EXAMPLES: LazyLock<Vec<Example>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("examples.json")).expect("演示样例格式错误")
});
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: u64,
    pub k: usize,
    pub p: String,
    pub s: usize,
    pub time: u64,
    pub approved: bool,
    pub rejected: bool,
    pub stop: bool,
    due: u64,
    pub attempt: u64,
}
impl Task {
    fn new(id: u64, k: usize, p: String, time: u64) -> Self {
        Self {
            id,
            k,
            p,
            s: 0,
            time,
            approved: false,
            rejected: false,
            stop: false,
            due: time + 1500,
            attempt: 1,
        }
    }
    fn mode(&self) -> usize {
        EXAMPLES[self.k].2
    }
    fn finished(&self) -> bool {
        self.s == if self.mode() == 0 { 4 } else { 3 }
    }
    fn waiting(&self) -> bool {
        self.s == 3 && self.mode() == 0 && !self.rejected && !self.approved && !self.stop
    }
    pub fn running(&self) -> bool {
        !self.stop && !self.rejected && !self.finished() && !self.waiting()
    }
    fn local(&self) -> bool {
        self.mode() == 1 || (self.mode() == 0 && self.s < 2)
    }
    pub fn document(&self) -> Result<String, String> {
        if self.s < 3 {
            return Err("尚未生成文档".into());
        }
        let x = &EXAMPLES[self.k];
        let mut text = format!("# {}\n\n{}\n", x.3, x.4);
        for section in &x.5 {
            text.push_str(&format!("\n## {}\n", section.replacen('|', "\n\n", 1)));
        }
        Ok(text + "\n*Echo 演示数据*\n")
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Board {
    pub tasks: Vec<Task>,
    pub online: bool,
    pub logs: Vec<(u64, String, String, u64)>,
    pub revision: u64,
    next: u64,
}
#[derive(Deserialize, Debug)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    Start {
        k: usize,
        p: String,
    },
    Toggle,
    Reset,
    Stop {
        id: u64,
    },
    Replay {
        id: u64,
    },
    Review {
        id: u64,
        attempt: u64,
        approve: bool,
    },
}
impl Board {
    pub fn seed(time: u64) -> Self {
        let mut b = Self {
            tasks: vec![],
            online: true,
            logs: vec![],
            revision: 1,
            next: 1001,
        };
        for (k, x) in EXAMPLES.iter().enumerate() {
            let mut t = Task::new(b.next, k, x.1.clone(), time);
            t.approved = k == 3;
            t.s = if t.approved { 4 } else { 3 };
            b.next += 1;
            b.tasks.push(t);
        }
        b.log(1001, "本地提取项目摘要", time);
        b.log(1001, "云端生成项目周报", time);
        b.log(1001, "等待管理员审批", time);
        b
    }
    pub fn valid(&self) -> bool {
        !self.tasks.is_empty()
            && self.tasks.iter().all(|t| {
                t.k < EXAMPLES.len() && t.s <= if t.mode() == 0 { 4 } else { 3 } && t.id < self.next
            })
    }
    fn log(&mut self, id: u64, msg: &str, time: u64) {
        let title = self
            .tasks
            .iter()
            .find(|t| t.id == id)
            .map(|t| EXAMPLES[t.k].0.clone())
            .unwrap_or_else(|| "MacBook Air".to_string());
        self.logs.insert(0, (time, title, msg.into(), id));
        self.logs.truncate(250);
    }
    fn get(&mut self, id: u64) -> Result<&mut Task, String> {
        self.tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| "任务不存在".into())
    }
    pub fn apply(&mut self, a: Action, admin: bool, time: u64) -> Result<(), String> {
        match a {
            Action::Start { k, p } => {
                if k >= EXAMPLES.len() || p.trim().is_empty() || p.chars().count() > 500 {
                    return Err("请选择演示任务并填写 1 至 500 字的指令".into());
                }
                if self.tasks.len() >= 200 {
                    return Err("已达到 200 条演示记录，请重置演示".into());
                }
                let id = self.next;
                self.next += 1;
                self.tasks
                    .insert(0, Task::new(id, k, p.trim().into(), time));
                self.log(id, "提交任务", time);
            }
            Action::Reset => {
                let mut fresh = Self::seed(time);
                fresh.revision = self.revision;
                for t in &mut fresh.tasks {
                    t.id += self.next - 1001
                }
                for log in &mut fresh.logs {
                    log.3 = self.next
                }
                fresh.next = self.next + fresh.tasks.len() as u64;
                *self = fresh;
            }
            Action::Toggle => {
                self.online = !self.online;
                if self.online {
                    for task in &mut self.tasks {
                        if task.local() {
                            task.due = time + 1500;
                        }
                    }
                }
                self.log(
                    0,
                    if self.online {
                        "模拟上线"
                    } else {
                        "模拟离线"
                    },
                    time,
                );
            }
            Action::Stop { id } => {
                let t = self.get(id)?;
                if !t.running() {
                    return Err("当前任务已结束或正在等待审批".into());
                }
                t.stop = true;
                self.log(id, "停止任务", time);
            }
            Action::Replay { id } => {
                let t = self.get(id)?;
                let attempt = t.attempt + 1;
                *t = Task::new(id, t.k, t.p.clone(), time);
                t.attempt = attempt;
                self.log(id, "重播任务", time);
            }
            Action::Review {
                id,
                attempt,
                approve,
            } => {
                if !admin {
                    return Err("请在管理窗口审批".into());
                }
                let t = self.get(id)?;
                if !t.waiting() || t.attempt != attempt {
                    return Err("该申请已失效，请重新查看任务".into());
                }
                t.approved = approve;
                t.rejected = !approve;
                t.due = time + 1800;
                self.log(
                    id,
                    if approve {
                        "管理员批准本次模拟写入"
                    } else {
                        "管理员拒绝上传"
                    },
                    time,
                );
            }
        }
        self.revision += 1;
        Ok(())
    }
    pub fn tick(&mut self, time: u64) -> bool {
        let mut changes = vec![];
        for t in &mut self.tasks {
            if !t.running() || t.due > time || (!self.online && t.local()) {
                continue;
            }
            let here = t.local();
            t.s += 1;
            t.due = time + 1500;
            changes.push((
                t.id,
                match t.s {
                    4 => "已模拟上传至团队云盘 · 版本 1",
                    3 => "生成文档",
                    _ if here => "本地处理完成",
                    _ => "云端模拟处理完成",
                },
            ));
            if t.waiting() {
                changes.push((t.id, "等待管理员审批"))
            }
        }
        if changes.is_empty() {
            return false;
        }
        for (id, name) in changes {
            self.log(id, name, time)
        }
        self.revision += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn review(b: &mut Board, approve: bool, attempt: u64) -> Result<(), String> {
        b.apply(
            Action::Review {
                id: 1001,
                attempt,
                approve,
            },
            true,
            100,
        )
    }
    #[test]
    fn approve_once() {
        let mut b = Board::seed(0);
        assert!(b
            .apply(
                Action::Review {
                    id: 1001,
                    attempt: 1,
                    approve: true
                },
                false,
                100
            )
            .is_err());
        review(&mut b, true, 1).unwrap();
        assert!(review(&mut b, true, 1).is_err());
        b.apply(Action::Toggle, false, 200).unwrap();
        assert!(b.tick(1900));
        assert!(!b.tick(4900));
        assert_eq!(b.tasks[0].s, 4);
    }
    #[test]
    fn reject_and_obsolete_review() {
        let mut b = Board::seed(0);
        review(&mut b, false, 1).unwrap();
        assert!(!b.tick(2000));
        b.apply(Action::Replay { id: 1001 }, false, 0).unwrap();
        for t in [1500, 3000, 4500] {
            assert!(b.tick(t))
        }
        assert!(review(&mut b, true, 1).is_err());
        assert!(review(&mut b, true, 2).is_ok());
    }
    #[test]
    fn handoff() {
        let mut b = Board::seed(0);
        b.apply(Action::Replay { id: 1001 }, false, 0).unwrap();
        b.apply(Action::Toggle, false, 1).unwrap();
        assert!(!b.tick(5000));
        b.apply(Action::Toggle, false, 6000).unwrap();
        assert!(b.tick(7500));
        assert!(b.tick(9000));
        b.apply(Action::Toggle, false, 9200).unwrap();
        assert!(b.tick(10500));
        assert!(b.tasks[0].waiting());
    }
    #[test]
    fn save_restore_and_stop() {
        let mut b = Board::seed(0);
        assert!(b
            .apply(
                Action::Start {
                    k: 99,
                    p: "x".into()
                },
                false,
                0
            )
            .is_err());
        b.apply(
            Action::Start {
                k: 1,
                p: "文件分类".into(),
            },
            false,
            0,
        )
        .unwrap();
        assert!(b.tasks[0].document().is_err());
        b.apply(Action::Stop { id: 1006 }, false, 100).unwrap();
        let mut restored: Board =
            serde_json::from_str(&serde_json::to_string(&b).unwrap()).unwrap();
        assert!(restored.valid());
        assert!(!restored.tick(5000));
        assert!(restored.tasks[1].document().unwrap().contains("项目周报"));
        restored.apply(Action::Reset, false, 5100).unwrap();
        assert!(!restored.tasks.iter().any(|t| t.id == 1001));
    }
}
