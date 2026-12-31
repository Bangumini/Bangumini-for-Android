import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import {
  collectionTasks,
  dismissCollectionTask,
  retryCollectionTask,
  type CollectionTask,
} from "../store/collection-tasks";

function describeTask(task: CollectionTask): string {
  if (task.kind === "set-collection-type") {
    return `同步状态 · ${task.payload.subjectTitle}`;
  }
  return `同步进度至第 ${task.payload.targetEp} 集 · ${task.payload.subjectTitle}`;
}

export function CollectionTaskDock() {
  const activeTasks = () => collectionTasks();
  const failedTasks = () => activeTasks().filter((t) => t.status === "failed");
  const headTask = () => failedTasks()[0] ?? activeTasks()[0] ?? null;

  return (
    <If when={headTask()}>
      {(task) => (
        <View
          testID="collection-task-dock"
          class="flex-row items-center justify-between gap-2 border-t border-border bg-card px-4 py-2.5"
        >
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="line-clamp-1 text-xs font-bold text-foreground">
              {task().status === "failed"
                ? `同步失败（共 ${activeTasks().length} 项）`
                : `正在后台同步（共 ${activeTasks().length} 项）`}
            </Text>
            <Text class="line-clamp-1 text-xs text-muted-foreground">
              {task().status === "failed" && task().lastError
                ? `${describeTask(task())}：${task().lastError}`
                : describeTask(task())}
            </Text>
          </View>

          <If when={task().status === "failed"}>
            <View class="flex-row items-center gap-1.5">
              <Button
                testID="task-dock-retry"
                onPress={() => {
                  Haptics.selection();
                  void retryCollectionTask(task().id);
                }}
                class="rounded-(--radius-sm) bg-primary px-2.5 py-1 active:bg-primary/85"
              >
                <Text class="text-xs font-bold text-primary-foreground">重试</Text>
              </Button>
              <Button
                testID="task-dock-dismiss"
                onPress={() => {
                  Haptics.selection();
                  void dismissCollectionTask(task().id);
                }}
                class="rounded-(--radius-sm) border border-border bg-secondary px-2 py-1 active:opacity-75"
              >
                <Text class="text-xs text-muted-foreground">取消</Text>
              </Button>
            </View>
          </If>
        </View>
      )}
    </If>
  );
}
