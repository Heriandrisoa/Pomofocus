using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Pomofocus.Desktop.Tasks;

public static class TasksIcon
{
    public static readonly Uri Uri = new("pack://application:,,,/Assets/tasks.ico");
    public static ImageSource Image { get; } = BitmapFrame.Create(Uri);
}
