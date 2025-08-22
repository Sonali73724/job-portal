const express = require('express');
const ejs = require('ejs');
const path = require('path');
const bcrypt = require('bcrypt');
const multer = require('multer');
const fs = require('fs');
const recruiter_route=require('./recruiter-route');
const session = require('express-session');
const db = require('./config/connection');
const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());


// Session configuration
app.use(session({
  secret: 'your-secret-key-here', // Change this to a secure secret key
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false, // Set to true if using HTTPS
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));


const is_requiter_login = (req, res, next) => {
  if (!req.session || !req.session.user || req.session.user.userType !== 'recruiter') {
    return res.redirect('/login');
  }
  next();
};
app.use('/recruiter', is_requiter_login, recruiter_route);



const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = file.fieldname === 'profilePhoto' ? 'public/uploads/photos/' : 'public/uploads/documents/';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, req.session.user.id + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: function (req, file, cb) {
    if (file.fieldname === 'profilePhoto') {
      if (file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(new Error('Only image files are allowed for profile photos'));
      }
    } else if (file.fieldname === 'document') {
      const allowedTypes = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
      if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Only PDF and Word documents are allowed'));
      }
    }
  }
});



// Middleware to make session data available to all templates
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  next();
});

// Existing routes
app.get('/', (req, res) => {
  res.render('index');
});

app.get('/job', async (req, res) => {
  try {
    let query = `
      SELECT j.*, GROUP_CONCAT(s.name) AS skills,
      (SELECT COUNT(*) FROM apply_jobs aj WHERE aj.job_id = j.id AND aj.user_id = ?) AS has_applied
      FROM jobs j
      LEFT JOIN job_skills js ON j.id = js.job_id
      LEFT JOIN skills s ON js.skill_id = s.id
      GROUP BY j.id
      ORDER BY j.created_at DESC
    `;
    
    const userId = req.session.user ? req.session.user.id : 0;
    const [jobs] = await db.query(query, [userId]);
    
    let [uniqueSkills] = await db.query('SELECT * FROM skills');
    const currentSkill = null;
    
    res.render('job', { 
      jobs, 
      uniqueSkills, 
      user: req.session.user || null, 
      currentSkill,
      applied: req.query.applied === 'true'
    });
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).send('Error fetching jobs');
  }
});

app.get('/job/:skill', async (req, res) => {
  try {
    const currentSkill = req.params.skill;
    let query = `
      SELECT j.*, GROUP_CONCAT(s.name) AS skills,
      (SELECT COUNT(*) FROM apply_jobs aj WHERE aj.job_id = j.id AND aj.user_id = ?) AS has_applied
      FROM jobs j
      JOIN job_skills js ON j.id = js.job_id
      LEFT JOIN skills s ON js.skill_id = s.id
      WHERE js.skill_id = ?
      GROUP BY j.id
      ORDER BY j.created_at DESC
    `;
    
    const userId = req.session.user ? req.session.user.id : 0;
    const [jobs] = await db.query(query, [userId, currentSkill]);
    
    let [uniqueSkills] = await db.query('SELECT * FROM skills');
    
    res.render('job', {
      jobs,
      uniqueSkills,
      currentSkill,
      user: req.session.user || null,
      applied: req.query.applied === 'true'
    });
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).send('Error fetching jobs');
  }
});
app.get('/hire-talent', async (req, res) => {
  try {
    // Fetch all job seekers with their skills
    let query = `
      SELECT u.*, GROUP_CONCAT(DISTINCT us.skill_name) AS skills_string
      FROM users u
      LEFT JOIN user_skills us ON u.id = us.user_id
      WHERE u.user_type = 'jobseeker'
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `;
    
    const [talents] = await db.query(query);
    
    // Process skills for each talent
    const processedTalents = talents.map(talent => ({
      ...talent,
      skills: talent.skills_string ? talent.skills_string.split(',') : []
    }));
    
    // Get unique skills for filtering - now from user_skills table
    const [skillsResult] = await db.query('SELECT DISTINCT skill_name as name FROM user_skills ORDER BY skill_name');
    const uniqueSkills = skillsResult.map(skill => skill.name);
    
    res.render('hire-talent', { 
      talents: processedTalents, 
      uniqueSkills,
      user: req.session.user || null 
    });
  } catch (error) {
    console.error('Error fetching talents:', error);
    res.status(500).send('Error fetching talents');
  }
});

app.get('/talent-profile/:id', async (req, res) => {
  try {
    const talentId = req.params.id;
    
    // Fetch talent details with skills
    let query = `
      SELECT u.*, GROUP_CONCAT(DISTINCT us.skill_name) AS skills_string
      FROM users u
      LEFT JOIN user_skills us ON u.id = us.user_id
      WHERE u.id = ? AND u.user_type = 'jobseeker'
      GROUP BY u.id
    `;
    
    const [talents] = await db.query(query, [talentId]);
    
    if (talents.length === 0) {
      return res.status(404).send('Talent not found');
    }
    
    const talent = {
      ...talents[0],
      skills: talents[0].skills_string ? talents[0].skills_string.split(',') : []
    };
    
    res.render('talent-profile', { 
      talent,
      user: req.session.user || null 
    });
  } catch (error) {
    console.error('Error fetching talent profile:', error);
    res.status(500).send('Error fetching talent profile');
  }
});

app.get('/contact', (req, res) => {
  res.render('contact');
});

app.get('/login', (req, res) => {
  // Redirect to home if already logged in
  if (req.session.user) {
    return res.redirect('/');
  }
  res.render('login');
});

app.get('/registration', (req, res) => {
  // Redirect to home if already logged in
  if (req.session.user) {
    return res.redirect('/');
  }
  res.render('registration');
});



// Logout route
app.get('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Session destruction error:', err);
    }
    res.redirect('/');
  });
});

// Registration route
app.post('/register', async (req, res) => {
  try {
    const { username, age, email, password, country, userType, marketing_emails } = req.body;
    
    const [existingUsers] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
    
    if (existingUsers.length > 0) {
      return res.status(400).send('User with this email already exists');
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const [result] = await db.query(
      'INSERT INTO users (username, email, password, age, country, user_type, marketing_emails) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [username, email, hashedPassword, age, country, userType, marketing_emails ? 1 : 0]
    );     
    
    res.redirect('/login?registered=true');
    
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).send('An error occurred during registration');
  }
});

// Updated login route with session
app.post('/login', async (req, res) => {
  try {
    const { username, password,userType } = req.body;
    
    const query = 'SELECT * FROM users WHERE email = ? and user_type =?';
    const [result] = await db.query(query, [username, userType]);
    
    if (result.length > 0) {
      const user = result[0];
      
      const isPasswordValid = await bcrypt.compare(password, user.password);
      
      if (isPasswordValid) {
        // Set session data
        req.session.user = {
          id: user.id,
          username: user.username,
          email: user.email,
          userType: user.user_type,
          country: user.country,
          age: user.age
        };
        
        // Redirect based on user type
        if (user.user_type === 'recruiter') {
          res.redirect('/');
        } else {
          res.redirect('/');
        }
      } else {
        res.render('login', { error: 'Invalid email/username or password' });
      }
    } else {
      res.render('login', { error: 'Invalid email/username or password' });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.render('login', { error: 'An error occurred during login' });
  }
});


// Profile route
app.get('/profile', async (req, res) => {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  
  try {
    // Get complete user data including skills
    const [userResult] = await db.query(`
      SELECT u.*, 
             GROUP_CONCAT(us.skill_name) as skills
      FROM users u 
      LEFT JOIN user_skills us ON u.id = us.user_id 
      WHERE u.id = ? 
      GROUP BY u.id
    `, [req.session.user.id]);
    
    if (userResult.length > 0) {
      const user = userResult[0];
      user.skills = user.skills ? user.skills.split(',') : [];
      res.render('profile', { user });
    } else {
      res.redirect('/login');
    }
  } catch (error) {
    console.error('Error fetching user profile:', error);
    res.status(500).send('Error loading profile');
  }
});

// Update personal information
app.put('/api/profile/personal', async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const { username, email, age, country, phone, bio } = req.body;
    const userId = req.session.user.id;

    const [result] = await db.query(
      'UPDATE users SET username = ?, email = ?, age = ?, country = ?, phone = ?, bio = ?, updated_at = NOW() WHERE id = ?',
      [username, email, age, country, phone, bio, userId]
    );

    // Update session data
    req.session.user = { ...req.session.user, username, email, age, country, phone, bio };

    res.json({ message: 'Personal information updated successfully' });
  } catch (error) {
    console.error('Error updating personal info:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Update skills and experience
app.put('/api/profile/skills', async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const { skills, experience, currentPosition } = req.body;
    const userId = req.session.user.id;

    // Start transaction
    await db.query('START TRANSACTION');

    try {
      // Update user experience and position
      await db.query(
        'UPDATE users SET experience = ?, current_position = ?, updated_at = NOW() WHERE id = ?',
        [experience, currentPosition, userId]
      );

      // Delete existing skills
      await db.query('DELETE FROM user_skills WHERE user_id = ?', [userId]);

      // Insert new skills
      if (skills && skills.length > 0) {
        const skillValues = skills.map(skill => [userId, skill]);
        await db.query(
          'INSERT INTO user_skills (user_id, skill_name) VALUES ?',
          [skillValues]
        );
      }

      await db.query('COMMIT');
      res.json({ message: 'Skills updated successfully' });
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  } catch (error) {
    console.error('Error updating skills:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Upload profile photo
app.post('/api/profile/photo', upload.single('profilePhoto'), async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const userId = req.session.user.id;
    const photoPath = '/uploads/photos/' + req.file.filename;

    // Delete old profile photo if exists
    const [oldPhoto] = await db.query('SELECT profile_photo FROM users WHERE id = ?', [userId]);
    if (oldPhoto[0] && oldPhoto[0].profile_photo) {
      const oldPhotoPath = path.join(__dirname, 'public', oldPhoto[0].profile_photo);
      if (fs.existsSync(oldPhotoPath)) {
        fs.unlinkSync(oldPhotoPath);
      }
    }

    // Update database
    await db.query(
      'UPDATE users SET profile_photo = ?, updated_at = NOW() WHERE id = ?',
      [photoPath, userId]
    );

    res.json({ 
      message: 'Profile photo updated successfully',
      photoUrl: photoPath
    });
  } catch (error) {
    console.error('Error uploading photo:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Upload documents (resume/cover letter)
app.post('/api/profile/document', upload.single('document'), async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const userId = req.session.user.id;
    const documentType = req.body.type;
    const documentPath = '/uploads/documents/' + req.file.filename;

    // Delete old document if exists
    const columnName = documentType === 'resume' ? 'resume_path' : 'cover_letter_path';
    const [oldDoc] = await db.query(`SELECT ${columnName} FROM users WHERE id = ?`, [userId]);
    if (oldDoc[0] && oldDoc[0][columnName]) {
      const oldDocPath = path.join(__dirname, 'public', oldDoc[0][columnName]);
      if (fs.existsSync(oldDocPath)) {
        fs.unlinkSync(oldDocPath);
      }
    }

    // Update database
    await db.query(
      `UPDATE users SET ${columnName} = ?, updated_at = NOW() WHERE id = ?`,
      [documentPath, userId]
    );

    // Insert into documents table
    await db.query(
      'INSERT INTO user_documents (user_id, document_type, file_name, file_path, file_size, mime_type) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, documentType, req.file.originalname, documentPath, req.file.size, req.file.mimetype]
    );

    res.json({ 
      message: 'Document uploaded successfully',
      documentPath: documentPath
    });
  } catch (error) {
    console.error('Error uploading document:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Delete document
app.delete('/api/profile/document/:type', async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const userId = req.session.user.id;
    const documentType = req.params.type;
    const columnName = documentType === 'resume' ? 'resume_path' : 'cover_letter_path';

    // Get current document path
    const [result] = await db.query(`SELECT ${columnName} FROM users WHERE id = ?`, [userId]);
    if (result[0] && result[0][columnName]) {
      const documentPath = path.join(__dirname, 'public', result[0][columnName]);
      if (fs.existsSync(documentPath)) {
        fs.unlinkSync(documentPath);
      }
    }

    // Update database
    await db.query(
      `UPDATE users SET ${columnName} = NULL, updated_at = NOW() WHERE id = ?`,
      [userId]
    );

    // Delete from documents table
    await db.query(
      'DELETE FROM user_documents WHERE user_id = ? AND document_type = ?',
      [userId, documentType]
    );

    res.json({ message: 'Document deleted successfully' });
  } catch (error) {
    console.error('Error deleting document:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Change password
app.put('/api/profile/password', async (req, res) => {
  try {
    if (!req.session.user) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const { currentPassword, newPassword } = req.body;
    const userId = req.session.user.id;

    // Get current password hash
    const [result] = await db.query('SELECT password FROM users WHERE id = ?', [userId]);
    if (result.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, result[0].password);
    if (!isCurrentPasswordValid) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Hash new password
    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    // Update password
    await db.query(
      'UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?',
      [hashedNewPassword, userId]
    );

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Error updating password:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});


app.get('/apply-job', async (req, res) => {
  try {
    const jobId = req.query.jobId;

    // Check if user is logged in
    if (!req.session.user) {
      return res.redirect('/login?redirect=' + encodeURIComponent(req.originalUrl));
    }

    // Check if user is a jobseeker
    if (req.session.user.userType !== 'jobseeker') {
      return res.status(403).send('Only jobseekers can apply for jobs');
    }

    await db.query(
      'INSERT INTO apply_jobs (user_id, job_id, applied_at) VALUES (?, ?, NOW())',
      [req.session.user.id, jobId]
    );

    res.redirect('/job?applied=true');

  } catch (error) {
    console.error('Error applying for job:', error);
    res.status(500).send('An error occurred while applying for the job');
  }
});




app.get('/my-applications', async (req, res) => {
    try {

      if(!req.session.user) {
        return res.redirect('/login?redirect=' + encodeURIComponent(req.originalUrl));
      }
      

        const statusFilter = req.query.status || 'all';
        let query = `
            SELECT aj.*, j.title AS job_title, j.role, j.location, j.salary, 
                   r.username AS recruiter_name, r.email AS recruiter_email
            FROM apply_jobs aj
            JOIN jobs j ON aj.job_id = j.id
            JOIN users r ON j.recruiter_id = r.id
            WHERE aj.user_id = ?
        `;
        
        const queryParams = [req.session.user.id];

        // Add status filter if not 'all'
        if (statusFilter !== 'all') {
            query += ' AND aj.status = ?';
            queryParams.push(statusFilter);
        }

        query += ' ORDER BY aj.applied_at DESC';

        const [applications] = await db.query(query, queryParams);

        // Get count of applications by status for filter display
        const [statusCounts] = await db.query(`
            SELECT 
                status,
                COUNT(*) as count
            FROM apply_jobs 
            WHERE user_id = ?
            GROUP BY status
        `, [req.session.user.id]);

        const statusCountMap = {};
        statusCounts.forEach(item => {
            statusCountMap[item.status] = item.count;
        });

        res.render('my-applications', { 
            applications,
            statusFilter,
            statusCounts: statusCountMap,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error fetching user applications:', error);
        res.status(500).send('Error fetching applications');
    }
});


app.listen(3000, () => {
  console.log('Server is running on port 3000');
});