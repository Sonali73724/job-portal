
const express = require('express');
const ejst = require('ejs');
const path = require('path');
const recruiter_route = express();
const db = require('./config/connection');





recruiter_route.get('/', (req, res) => {
  res.render('recruiter/index');
});

recruiter_route.get('/job', async (req, res) => {
    try {
        const [jobs] = await db.query(`
            SELECT j.*, GROUP_CONCAT(s.name) AS skills
            FROM jobs j
            LEFT JOIN job_skills js ON j.id = js.job_id
            LEFT JOIN skills s ON js.skill_id = s.id
            WHERE j.recruiter_id = ?
            GROUP BY j.id
            ORDER BY j.created_at DESC
        `, [req.session.user.id]);

        res.render('recruiter/jobs', { jobs });
    } catch (error) {
        console.error('Error fetching jobs:', error);
        res.status(500).send('Error fetching jobs');
    }
});

// Show edit job form
recruiter_route.get('/job/edit/:id', async (req, res) => {
    try {
        const [job] = await db.query(`
            SELECT j.*, GROUP_CONCAT(s.name) AS skills
            FROM jobs j
            LEFT JOIN job_skills js ON j.id = js.job_id
            LEFT JOIN skills s ON js.skill_id = s.id
            WHERE j.id = ? AND j.recruiter_id = ?
            GROUP BY j.id
        `, [req.params.id, req.session.user.id]);

        if (job.length === 0) {
            return res.status(404).send('Job not found');
        }

        res.render('recruiter/edit-job', { job: job[0] });
    } catch (error) {
        console.error('Error fetching job for edit:', error);
        res.status(500).send('Error fetching job');
    }
});

// Update job
recruiter_route.post('/job/edit/:id', async (req, res) => {
    try {
        const {
            jobTitle,
            jobRole,
            jobSkills,
            jobDescription,
            jobVacancy,
            jobSalary,
            jobLocation,
            applicationDeadline
        } = req.body;

        await db.query('START TRANSACTION');

        // Update job details
        await db.query(`
            UPDATE jobs
            SET title = ?, role = ?, description = ?, vacancy = ?, salary = ?, location = ?, application_deadline = ?
            WHERE id = ? AND recruiter_id = ?
        `, [jobTitle, jobRole, jobDescription, jobVacancy, jobSalary, jobLocation, applicationDeadline, req.params.id, req.session.user.id]);

        // Delete existing skills for this job
        await db.query('DELETE FROM job_skills WHERE job_id = ?', [req.params.id]);

        // Add new skills
        const skillsArray = Array.isArray(jobSkills) ? jobSkills : jobSkills.split(',').map(skill => skill.trim());
        for (const skill of skillsArray) {
            const [skillResult] = await db.query('INSERT IGNORE INTO skills (name) VALUES (?)', [skill]);
            const skillId = skillResult.insertId || (await db.query('SELECT id FROM skills WHERE name = ?', [skill]))[0][0].id;
            await db.query('INSERT INTO job_skills (job_id, skill_id) VALUES (?, ?)', [req.params.id, skillId]);
        }

        await db.query('COMMIT');
        res.redirect('/recruiter/job');
    } catch (error) {
        await db.query('ROLLBACK');
        console.error('Error updating job:', error);
        res.status(500).send('Error updating job');
    }
});

// Delete job
recruiter_route.post('/job/delete/:id', async (req, res) => {
    try {
        await db.query('DELETE FROM jobs WHERE id = ? AND recruiter_id = ?', [req.params.id, req.session.user.id]);
        res.redirect('/recruiter/job');
    } catch (error) {
        console.error('Error deleting job:', error);
        res.status(500).send('Error deleting job');
    }
});

recruiter_route.get('/post-jobs', (req, res) => {
  res.render('recruiter/post-jobs');
});

recruiter_route.get('/review-app', async (req, res) => {
    try {
        const [applications] = await db.query(`
            SELECT aj.*, j.title AS job_title, u.username, u.email, u.phone, u.experience, u.profile_photo, u.resume_path
            FROM apply_jobs aj
            JOIN jobs j ON aj.job_id = j.id
            JOIN users u ON aj.user_id = u.id
            WHERE j.recruiter_id = ?
            ORDER BY aj.applied_at DESC
        `, [req.session.user.id]);

        res.render('recruiter/review application', { applications });
    } catch (error) {
        console.error('Error fetching applications:', error);
        res.status(500).send('Error fetching applications');
    }
});

recruiter_route.get('/review-application/:id', async (req, res) => {
    try {
        const [application] = await db.query(`
            SELECT aj.*, j.title AS job_title, u.username, u.email, u.phone, u.experience, u.profile_photo, u.resume_path, u.cover_letter_path
            FROM apply_jobs aj
            JOIN jobs j ON aj.job_id = j.id
            JOIN users u ON aj.user_id = u.id
            LEFT JOIN user_skills us ON u.id = us.user_id
            
            WHERE aj.id = ? AND j.recruiter_id = ?
            GROUP BY aj.id
        `, [req.params.id, req.session.user.id]);

        if (application.length === 0) {
            return res.status(404).send('Application not found');
        }

        res.render('recruiter/review-app-details', { application: application[0] });
    } catch (error) {
        console.error('Error fetching application details:', error);
        res.status(500).send('Error fetching application details');
    }
});

recruiter_route.post('/update-application-status', async (req, res) => {
  try {
    const { applicationId, status } = req.body;
    
    // Ensure the user is a recruiter
    if (!req.session.user || req.session.user.userType !== 'recruiter') {
      return res.status(403).json({ success: false, message: 'Unauthorized' });
    }

    await db.query(
      'UPDATE apply_jobs SET status = ? WHERE id = ?',
      [status, applicationId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error updating application status:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Schedule interview
recruiter_route.post('/schedule-interview', async (req, res) => {
  try {
    const { applicationId, interviewDateTime, meetingLink } = req.body;
    
    // Ensure the user is a recruiter
    if (!req.session.user || req.session.user.userType !== 'recruiter') {
      return res.status(403).json({ success: false, message: 'Unauthorized' });
    }

    await db.query(
      'UPDATE apply_jobs SET status = ?, interview_datetime = ?, meeting_link = ? WHERE id = ?',
      ['interviewed', interviewDateTime, meetingLink, applicationId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error scheduling interview:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});



// Add this new route
recruiter_route.get('/get-interviews', async (req, res) => {
  try {
    // Ensure the user is a recruiter
    if (!req.session.user || req.session.user.userType !== 'recruiter') {
      return res.status(403).json({ success: false, message: 'Unauthorized' });
    }

    const [interviews] = await db.query(`
      SELECT aj.id, aj.interview_datetime,aj.meeting_link, u.username, j.title AS job_title
      FROM apply_jobs aj
      JOIN users u ON aj.user_id = u.id
      JOIN jobs j ON aj.job_id = j.id
      WHERE j.recruiter_id = ? AND aj.status = 'interviewed'
      ORDER BY aj.interview_datetime
    `, [req.session.user.id]);

    const events = interviews.map(interview => ({
      title: `Interview with ${interview.username} for ${interview.job_title}`,
      start: interview.interview_datetime,
      end: new Date(new Date(interview.interview_datetime).getTime() + 60*60*1000), 
      id: interview.id,
      meeting_link: interview.meeting_link
    }));

    res.json(events);
  } catch (error) {
    console.error('Error fetching interviews:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});


recruiter_route.get('/dashboard-data', async (req, res) => {
  try {
    // Ensure the user is a recruiter
    if (!req.session.user || req.session.user.userType !== 'recruiter') {
      return res.status(403).json({ success: false, message: 'Unauthorized' });
    }

    const recruiterId = req.session.user.id;

    // Get total jobs
    const [totalJobs] = await db.query('SELECT COUNT(*) as count FROM jobs WHERE recruiter_id = ?', [recruiterId]);

    // Get total applications
    const [totalApplications] = await db.query(`
      SELECT COUNT(*) as count 
      FROM apply_jobs aj
      JOIN jobs j ON aj.job_id = j.id
      WHERE j.recruiter_id = ?
    `, [recruiterId]);

    // Get total hirings (assuming 'hired' is a status in apply_jobs table)
    const [totalHiring] = await db.query(`
      SELECT COUNT(*) as count 
      FROM apply_jobs aj
      JOIN jobs j ON aj.job_id = j.id
      WHERE j.recruiter_id = ? AND aj.status = 'accepted'
    `, [recruiterId]);

    res.json({
      totalJobs: totalJobs[0].count,
      totalApplications: totalApplications[0].count,
      totalHiring: totalHiring[0].count
    });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

recruiter_route.post('/post-jobs', async (req, res) => {

    try {
        const {
            jobTitle,
            jobRole,
            jobSkills,
            jobDescription,
            jobVacancy,
            jobSalary,
            jobLocation,
            applicationDeadline
        } = req.body;

        // Start a transaction
        await db.query('START TRANSACTION');

        // Insert the job
        const [jobResult] = await db.query(`
            INSERT INTO jobs (
                recruiter_id,
                title,
                role,
                description,
                vacancy,
                salary,
                location,
                application_deadline,
                created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
        `, [
            req.session.user.id,
            jobTitle,
            jobRole,
            jobDescription,
            jobVacancy,
            jobSalary,
            jobLocation,
            applicationDeadline
        ]);

        const jobId = jobResult.insertId;

        // Process skills
        const skillsArray = Array.isArray(jobSkills) ? jobSkills : jobSkills.split(',').map(skill => skill.trim());

        for (const skill of skillsArray) {
            // Insert skill if it doesn't exist
            const [skillResult] = await db.query('INSERT IGNORE INTO skills (name) VALUES (?)', [skill]);
            const skillId = skillResult.insertId || (await db.query('SELECT id FROM skills WHERE name = ?', [skill]))[0][0].id;

            // Link skill to job
            await db.query('INSERT INTO job_skills (job_id, skill_id) VALUES (?, ?)', [jobId, skillId]);
        }

        // Commit the transaction
        await db.query('COMMIT');

        res.redirect('/recruiter/job');

    } catch (error) {
        // Rollback in case of error
        await db.query('ROLLBACK');
        console.error('Error saving job:', error);
        res.status(500).json({ success: false, message: 'Error saving job' });
    }
});



module.exports=recruiter_route;